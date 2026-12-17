import { Injectable, Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { Order, shippingTypeEnum, stateEnum } from '../order/order.entity'; 

const FROM_EMAIL = 'Eman <no-reply@send.eman.com.ar>'; 

const REPLY_TO = 'emantiendaonline@gmail.com'; 

const WHATSAPP_NUMBER = '5493404535333';

@Injectable()
export class EmailService {
    private readonly resend: Resend;
    private readonly logger = new Logger(EmailService.name);

    constructor() {
        this.resend = new Resend(process.env.RESEND_API_KEY);
    }

    private orderButton(orderId: string) {
        const url = `${process.env.FRONTEND_URL}/order-confirm?orderId=${orderId}`;
        return `
            <p style="text-align: center; margin: 24px 0;">
                <a href="${url}" style="background: #C9A84C; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
                    Ver el estado de mi pedido
                </a>
            </p>
        `;
    }

    async sendPaymentConfirmation(order: Order) {
        if (!order.guestEmail) {
            this.logger.warn(`Orden ${order.id} sin email, no se puede enviar confirmación`);
            return;
        }
        console.log('📧 Intentando enviar mail a:', order.guestEmail)
        try {
            const whatsappText = encodeURIComponent(
                `Hola! Mi pedido es el #${order.id.slice(0, 8)}, quería coordinar ${
                    order.shippingType === shippingTypeEnum.RETIRO_EN_LOCAL? 'el retiro' : 'la entrega'
                }.`
            );
            const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${whatsappText}`;

            const shippingMessage = order.shippingType === shippingTypeEnum.RETIRO_EN_LOCAL
                ? `<p>Elegiste <strong>retiro en el local</strong>. Escribinos por <a href="${whatsappUrl}" style="color: #C9A84C;">WhatsApp</a> para coordinar cuándo pasar a buscar tu pedido.</p>`
                : order.shippingType === shippingTypeEnum.COORDINADO
                    ? `<p>Elegiste <strong>entrega coordinada</strong>. Nos vamos a comunicar con vos por WhatsApp para acordar día y horario. Si preferís, escribinos vos a este <a href="${whatsappUrl}" style="color: #C9A84C;">link</a>.</p>`
                    : `<p>Te avisaremos por este mismo medio cuando tu pedido sea despachado.</p>`;
                    
            const response = await this.resend.emails.send({
                from: FROM_EMAIL, 
                replyTo: REPLY_TO,
                to: order.guestEmail,
                subject: `¡Tu pedido #${order.id.slice(0, 8)} fue confirmado!`,
                html: `
                    <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                        <h2 style="color: #C9A84C;">¡Gracias por tu compra, ${order.guestName}!</h2>
                        <p>Tu pago fue aprobado y ya estamos preparando tu pedido.</p>
                        <p><strong>Número de orden:</strong> ${order.id}</p>
                        <p><strong>Total:</strong> $${Number(order.total).toLocaleString('es-AR')}</p>
                        ${shippingMessage}
                        ${this.orderButton(order.id)}
                    </div>
                `,
            });

            if (response.error) {
                this.logger.error(`Resend rechazó el envío para orden ${order.id}: ${JSON.stringify(response.error)}`);
                return;
            }

            this.logger.log(`Email de confirmación enviado para orden ${order.id}`);
        } catch (error) {
            // Importante: un fallo de email NO debe frenar el flujo del webhook
            this.logger.error(`Error enviando email de confirmación para orden ${order.id}`, error);
        }
    }

    

async sendDispatchNotification(order: Order): Promise<{ invoiceSent: boolean }> {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede enviar notificación de despacho`);
        return { invoiceSent: false };
    }

    if (!order.trackingNumber) {
        this.logger.warn(`Orden ${order.id} marcada como enviada sin número de seguimiento, no se envía notificación`);
        return { invoiceSent: false };
    }

    let attachments: { filename: string; content: Buffer }[] | undefined;

    if (order.invoiceUrl) {
        try {
            const res = await fetch(order.invoiceUrl);
            const arrayBuffer = await res.arrayBuffer();
            attachments = [{
                filename: `Factura-${order.id.slice(0, 8)}.pdf`,
                content: Buffer.from(arrayBuffer),
            }];
        } catch (err) {
            this.logger.error(`No se pudo descargar la factura para adjuntarla en orden ${order.id}`, err);
        }
    }

    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `¡Tu pedido #${order.id.slice(0, 8)} fue despachado!`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">¡Tu pedido está en camino, ${order.guestName}!</h2>
                    <p>Ya despachamos tu pedido por Correo Argentino.</p>
                    <p><strong>Número de orden:</strong> ${order.id}</p>
                    <p><strong>Número de seguimiento:</strong> ${order.trackingNumber}</p>
                    <p>Podés rastrear tu pedido en el <a href="https://www.correoargentino.com.ar/formularios/e-commerce" style="color: #C9A84C;">sitio de Correo Argentino</a> con ese número.</p>
                    ${attachments ? '<p>Adjuntamos también la factura de tu compra.</p>' : ''}
                </div>
            `,
            ...(attachments ? { attachments } : {}),
        });

        if (response.error) {
            this.logger.error(`Resend rechazó el envío de despacho para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return { invoiceSent: false };;
        }

        this.logger.log(`Email de despacho enviado para orden ${order.id}${attachments ? ' (con factura adjunta)' : ''}`);
        return { invoiceSent: !!attachments };
    } catch (error) {
        this.logger.error(`Error enviando email de despacho para orden ${order.id}`, error);
        return { invoiceSent: false };
    }
}

// Para cuando la factura se sube DESPUÉS de que el pedido ya fue despachado
async sendInvoiceEmail(order: Order): Promise<{ invoiceSent: boolean }> {
    if (!order.guestEmail || !order.invoiceUrl) {
        this.logger.warn(`Orden ${order.id} sin email o sin factura, no se puede enviar`);
        return { invoiceSent: false };
    }
    try {
        const res = await fetch(order.invoiceUrl);
        const arrayBuffer = await res.arrayBuffer();

        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Factura de tu pedido #${order.id.slice(0, 8)}`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Tu factura</h2>
                    <p>Hola ${order.guestName}, te adjuntamos la factura de tu pedido <strong>#${order.id.slice(0, 8)}</strong>.</p>
                    <p>
                        ¡Gracias por elegir Eman! Esperamos que disfrutes tu compra
                        y volver a verte pronto. 💛
                    </p>
                </div>
            `,
            attachments: [{
                filename: `Factura-${order.id.slice(0, 8)}.pdf`,
                content: Buffer.from(arrayBuffer),
            }],
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el envío de factura para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return { invoiceSent: false };
        }

        this.logger.log(`Factura enviada para orden ${order.id}`);
        return { invoiceSent: true };
    } catch (error) {
        this.logger.error(`Error enviando factura para orden ${order.id}`, error);
        return { invoiceSent: false };
    }
}


async sendPasswordResetEmail(email: string, resetUrl: string) {
    console.log('📧 Intentando enviar mail de reset a:', email)
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: email,
            subject: 'Recuperá tu contraseña',
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Recuperá tu contraseña</h2>
                    <p>Recibimos una solicitud para restablecer tu contraseña. Si fuiste vos, hacé clic en el siguiente botón:</p>
                    <p style="text-align: center; margin: 24px 0;">
                        <a href="${resetUrl}" style="background: #C9A84C; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
                            Restablecer contraseña
                        </a>
                    </p>
                    <p>Este link vence en 30 minutos. Si no solicitaste este cambio, podés ignorar este correo.</p>
                </div>
            `,
        });

        if (response.error) {
            this.logger.error(`Resend rechazó el envío de reset para ${email}: ${JSON.stringify(response.error)}`);
            return;
        }

        this.logger.log(`Email de reset de contraseña enviado a ${email}`);
    } catch (error) {
        this.logger.error(`Error enviando email de reset a ${email}`, error);
    }
}


async sendAdminOrderReadyToShip(order: Order) {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
        this.logger.warn('ADMIN_EMAIL no configurado, no se puede avisar a Andrea');
        return;
    }

    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            to: adminEmail,
            subject: `Pedido #${order.id.slice(0, 8)} aprobado tras revisión — preparar envío`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Pago aprobado tras revisión de Mercado Pago</h2>
                    <p>El pedido <strong>#${order.id.slice(0, 8)}</strong> de ${order.guestName} había quedado en revisión antifraude y ahora se aprobó.</p>
                    <p><strong>Total:</strong> $${Number(order.total).toLocaleString('es-AR')}</p>
                    <p>Ya podés generar la etiqueta y preparar el paquete para este pedido.</p>
                </div>
            `,
        });

        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de aprobación tardía para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }

        this.logger.log(`Aviso de aprobación tardía enviado a Andrea para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de aprobación tardía para orden ${order.id}`, error);
    }
}

async sendAdminOrderRejectedAfterReview(order: Order) {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
        this.logger.warn('ADMIN_EMAIL no configurado, no se puede avisar a Andrea');
        return;
    }

    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            to: adminEmail,
            subject: `Pedido #${order.id.slice(0, 8)} rechazado tras revisión`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Pago rechazado tras revisión de Mercado Pago</h2>
                    <p>El pedido <strong>#${order.id.slice(0, 8)}</strong> de ${order.guestName} había quedado en revisión antifraude y finalmente se rechazó.</p>
                    <p>No hace falta que hagas nada — el stock ya se repuso automáticamente.</p>
                </div>
            `,
        });

        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de rechazo tardío para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }

        this.logger.log(`Aviso de rechazo tardío enviado a Andrea para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de rechazo tardío para orden ${order.id}`, error);
    }
}

async sendAdminLatePaymentAlert(order: Order, mpPaymentId: string) {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
        this.logger.warn('ADMIN_EMAIL no configurado, no se puede avisar a Andrea');
        return;
    }

    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            to: adminEmail,
            subject: `⚠️ Pedido #${order.id.slice(0, 8)} aprobado después de haber sido cancelado — revisar a mano`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Atención: pago aprobado sobre un pedido ya cancelado</h2>
                    <p>El pedido <strong>#${order.id.slice(0, 8)}</strong> de ${order.guestName} había sido cancelado automáticamente (y su stock ya fue repuesto), pero Mercado Pago acaba de confirmar el pago como aprobado.</p>
                    <p><strong>Total:</strong> $${Number(order.total).toLocaleString('es-AR')}</p>
                    <p><strong>ID de pago en Mercado Pago:</strong> ${mpPaymentId}</p>
                    <p>Buscá ese ID en tu cuenta de Mercado Pago (Actividad) para confirmar que el dinero efectivamente ingresó antes de decidir qué hacer.</p>
                    <p>Revisá si todavía hay stock disponible para cubrir este pedido, o si hay que contactar al cliente para coordinar un reembolso.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó la alerta de pago tardío para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }

        this.logger.log(`Alerta de pago tardío enviada a Andrea para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando alerta de pago tardío para orden ${order.id}`, error);
    }
}

async sendPaymentUnderReview(order: Order) {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede avisar que está en revisión`);
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Tu pedido #${order.id.slice(0, 8)} está siendo revisado`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Estamos revisando tu pago</h2>
                    <p>Hola ${order.guestName}, tu pago para el pedido <strong>#${order.id.slice(0, 8)}</strong> está en revisión por Mercado Pago.</p>
                    <p>No vamos a preparar tu pedido hasta que el pago se confirme. Te avisamos por este medio en cuanto tengamos una respuesta.</p>
                    <p>Si pasadas 72 hs no se confirma, el pedido se cancela automáticamente.</p>
                        ${this.orderButton(order.id)}
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de revisión para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Aviso de revisión enviado al cliente para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de revisión para orden ${order.id}`, error);
    }
}

async sendPaymentRejection(order: Order) {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede enviar aviso de rechazo`);
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Tu pago para el pedido #${order.id.slice(0, 8)} no pudo procesarse`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">No pudimos procesar tu pago</h2>
                    <p>Hola ${order.guestName}, tu pago para el pedido <strong>#${order.id.slice(0, 8)}</strong> no fue aprobado.</p>
                    <p>No te preocupes, no se te realizó ningún cobro. Podés volver a intentar la compra cuando quieras.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de rechazo para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Aviso de rechazo enviado al cliente para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de rechazo para orden ${order.id}`, error);
    }
}

async sendAdminReviewTimeoutAlert(order: Order) {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
        this.logger.warn('ADMIN_EMAIL no configurado, no se puede avisar a Andrea');
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            to: adminEmail,
            subject: `Pedido #${order.id.slice(0, 8)} cancelado por demora en la revisión de MP`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Pedido cancelado por vencimiento de revisión</h2>
                    <p>El pedido <strong>#${order.id.slice(0, 8)}</strong> de ${order.guestName} llevaba demasiado tiempo en revisión de Mercado Pago y se canceló automáticamente.</p>
                    <p>El stock ya fue repuesto. Si Mercado Pago aprueba el pago más adelante, te vamos a avisar aparte para que decidas qué hacer.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó la alerta de vencimiento de revisión para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Alerta de vencimiento de revisión enviada a Andrea para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando alerta de vencimiento de revisión para orden ${order.id}`, error);
    }
}


async sendPaymentTimeoutNotice(order: Order) {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede enviar aviso de vencimiento`);
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Tu pedido #${order.id.slice(0, 8)} fue cancelado`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Tu pedido fue cancelado</h2>
                    <p>Hola ${order.guestName}, la revisión de tu pago tardó más de lo esperado y cancelamos el pedido <strong>#${order.id.slice(0, 8)}</strong>.</p>
                    <p>Si Mercado Pago termina confirmando tu pago más adelante, nos vamos a poner en contacto con vos directamente. Si no, no se te realizó ningún cobro.</p>
                ${this.orderButton(order.id)}
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de vencimiento para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Aviso de vencimiento enviado al cliente para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de vencimiento para orden ${order.id}`, error);
    }

}

async sendPaymentApprovedNeedsContact(order: Order) {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede avisar del pago tardío`);
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Tu pago del pedido #${order.id.slice(0, 8)} fue confirmado — te contactamos en breve`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Recibimos tu pago</h2>
                    <p>Hola ${order.guestName}, confirmamos que tu pago del pedido <strong>#${order.id.slice(0, 8)}</strong> fue aprobado.</p>
                    <p>Como la confirmación tardó más de lo habitual, necesitamos verificar la disponibilidad de tu pedido antes de despacharlo. Nos vamos a comunicar con vos a la brevedad.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de pago tardío para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Aviso de pago tardío enviado al cliente para orden ${order.id}`);
        } catch (error) {
            this.logger.error(`Error enviando aviso de pago tardío para orden ${order.id}`, error);
        }
}

async sendWithdrawalConfirmation(order: Order, code: string) {
    if (!order.guestEmail) {
        this.logger.warn(`Orden ${order.id} sin email, no se puede enviar el código de arrepentimiento`);
        return;
    }
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Recibimos tu solicitud de arrepentimiento — código ${code}`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Recibimos tu solicitud</h2>
                    <p>Hola ${order.guestName}, registramos tu solicitud de arrepentimiento para el pedido <strong>#${order.id.slice(0, 8)}</strong>.</p>
                    <p><strong>Código de identificación:</strong> ${code}</p>
                    <p>Nos vamos a comunicar con vos para coordinar la devolución. El costo del envío de devolución está a cargo de Eman.</p>
                    <p>Guardá este código por cualquier consulta.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el código de arrepentimiento para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Código de arrepentimiento enviado para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando código de arrepentimiento para orden ${order.id}`, error);
    }
}

async sendAdminWithdrawalRequest(order: Order, code: string, outOfTerm: boolean, note?: string | null) {
    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
        this.logger.warn('ADMIN_EMAIL no configurado, no se puede avisar a Andrea del arrepentimiento');
        return;
    }
    const safeNote = note ? note.replace(/</g, '&lt;').replace(/>/g, '&gt;') : null;
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            to: adminEmail,
            subject: `Arrepentimiento ${code} — pedido #${order.id.slice(0, 8)}`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Nueva solicitud de arrepentimiento</h2>
                    <p><strong>Código:</strong> ${code}</p>
                    <p><strong>Pedido:</strong> #${order.id.slice(0, 8)} (estado: ${order.state})</p>
                    <p><strong>Nombre:</strong> ${order.guestName}</p>
                    <p><strong>Email:</strong> ${order.guestEmail}</p>
                    <p><strong>Celular:</strong> ${order.guestPhone ?? '—'}</p>
                    ${order.deliveredAt ? `<p><strong>Entregado el:</strong> ${order.deliveredAt.toLocaleDateString('es-AR')}</p>` : ''}
                    ${outOfTerm ? '<p style="color: #b00020;"><strong>⚠️ Pasaron más de 10 días desde la entrega registrada.</strong> Revisá la fecha real de recepción antes de responder.</p>' : ''}
                    ${safeNote ? `<p><strong>Prendas a devolver:</strong> ${safeNote}</p>` : '<p>No especificó prendas: asumí el pedido completo y confirmalo con la clienta.</p>'}
                    ${order.state === stateEnum.CONFIRMADO ? '<p>El pedido figura como no enviado: si todavía no lo despachaste, cancelalo desde el panel y reintegrá el pago.</p>' : ''}
                    <p>Contactá a la clienta, coordiná la devolución (el envío corre por cuenta de Eman) y reintegrá el pago por el mismo medio cuando recibas la prenda.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de arrepentimiento para orden ${order.id}: ${JSON.stringify(response.error)}`);
            return;
        }
        this.logger.log(`Aviso de arrepentimiento enviado a Andrea para orden ${order.id}`);
    } catch (error) {
        this.logger.error(`Error enviando aviso de arrepentimiento para orden ${order.id}`, error);
    }
}

async sendWithdrawalRejected(order: Order, reason: string) {
    if (!order.guestEmail) return;
    const safeReason = reason.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    try {
        const response = await this.resend.emails.send({
            from: FROM_EMAIL,
            replyTo: REPLY_TO,
            to: order.guestEmail,
            subject: `Novedades sobre tu solicitud de arrepentimiento ${order.withdrawalCode}`,
            html: `
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C9A84C;">Respuesta a tu solicitud</h2>
                    <p>Hola ${order.guestName}, revisamos tu solicitud de arrepentimiento del pedido <strong>#${order.id.slice(0, 8)}</strong> y no pudimos darle curso.</p>
                    <p><strong>Motivo:</strong> ${safeReason}</p>
                    <p>Si tenés dudas, respondé este correo y lo vemos juntos.</p>
                </div>
            `,
        });
        if (response.error) {
            this.logger.error(`Resend rechazó el aviso de rechazo de arrepentimiento para orden ${order.id}: ${JSON.stringify(response.error)}`);
        }
    } catch (error) {
        this.logger.error(`Error enviando aviso de rechazo de arrepentimiento para orden ${order.id}`, error);
    }
}

}