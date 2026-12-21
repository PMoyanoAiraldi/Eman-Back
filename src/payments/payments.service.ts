import { BadGatewayException, BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { MercadoPagoConfig, Preference } from 'mercadopago';
import { InjectRepository } from '@nestjs/typeorm';
import { cancelReasonEnum, Order } from '../order/order.entity';
import { DataSource, Repository } from 'typeorm';
import { Payment } from 'mercadopago';
import { PaymentFormData, MercadoPagoWebhookQuery, MercadoPagoWebhookBody } from './payments.types';
import { stateEnum } from '../order/order.entity';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ProductVariants } from '../productVariants/productVariants.entity';
import { methodEnum, Payments, statusEnum } from './payments.entity';
import { EmailService } from 'src/email/email.service';

// Tarjetas que NO queremos ofrecer (todo lo que no sea Visa/Mastercard).
// Si Andrea quiere sumar/sacar alguna en el futuro, se edita esta lista.
const EXCLUDED_CARD_BRANDS = ['amex', 'naranja', 'cabal', 'cencosud', 'tarshop', 'diners'];

// Traduce lo que devuelve MP a tus enums en español
const mapMethod = (paymentTypeId: string): methodEnum => {
    if (paymentTypeId === 'debit_card') return methodEnum.TARJETA_DEBITO;
    if (paymentTypeId === 'credit_card') return methodEnum.TARJETA_CREDITO;
    return methodEnum.TRANSFERENCIA;
};

const mapStatus = (mpStatus: string): statusEnum => {
    if (mpStatus === 'approved') return statusEnum.APROBADO;
    if (mpStatus === 'rejected') return statusEnum.RECHAZADO;
    return statusEnum.PENDIENTE; // in_process
};


@Injectable()
export class PaymentsService {
    private client: MercadoPagoConfig;

    constructor(
        @InjectRepository(Order)
        private readonly orderRepository: Repository<Order>,
        @InjectRepository(Payments)
        private readonly paymentsRepository: Repository<Payments>,
        private dataSource: DataSource,
        private readonly emailService: EmailService
    ) {
        this.client = new MercadoPagoConfig({
            accessToken: process.env.MP_ACCESS_TOKEN as string,
        });
    }

    async createPreference( orderId: string) {

        // 1. Buscar la orden con sus detalles
        const order = await this.orderRepository.findOne({
            where: { id: orderId },
            relations: ['orderDetail']
            })
            
            if (!order) throw new NotFoundException(`Orden ${orderId} no encontrada`)
        
            if (order.state !== stateEnum.PENDIENTE) {
                throw new BadRequestException('La orden ya no está pendiente')
            }

        // 2. Crear la preferencia en MercadoPago
        const preference = new Preference(this.client);

        const response = await preference.create({
            body: {
                items: order.orderDetail.map(detail => ({
                    id:          detail.id,
                    title:       detail.productName,
                    quantity:    detail.quantity,
                    unit_price:  Number(detail.unitPrice),
                    currency_id: 'ARS',
                })),
                shipments: {
                    cost: Number(order.shippingCost),
                    mode: 'not_specified',
                },
                payment_methods: {
                    excluded_payment_methods: EXCLUDED_CARD_BRANDS.map(id => ({ id })),
                    excluded_payment_types: [
                        { id: 'ticket' }, // saca efectivo (Rapipago/Pago Fácil)
                    ],
                },
                // back_urls: {
                //     success: `${process.env.FRONTEND_URL}/order-confirm?orderId=${orderId}`, debo colcoar la url deployada en .env para que funcione
                //     failure: `${process.env.FRONTEND_URL}/checkout`,
                //     pending: `${process.env.FRONTEND_URL}/order-pending?orderId=${orderId}`,
                //},
                //auto_return: 'approved',
                external_reference: orderId,
                notification_url: `${process.env.BACKEND_URL}/payments/webhook`,
            }
        });

        return { preferenceId: response.id, initPoint: response.init_point }
    }

    async processPayment(formData: PaymentFormData, orderId: string) {
        const order = await this.orderRepository.findOne({ where: { id: orderId } });
        
        if (!order) throw new NotFoundException(`Orden ${orderId} no encontrada`);
        

        if (order.state !== stateEnum.PENDIENTE) {
            throw new BadRequestException('Tu pedido venció. Volvé a armarlo para continuar.')
        }
        
        const payment = new Payment(this.client);

        let result: Awaited<ReturnType<Payment['create']>>; 
        try{
            
            result = await payment.create({
            body: {
                transaction_amount: Number(order.total), // importante: el monto sale de TU orden, no del formData del front (evita manipulación)
                token: formData.token,
                description: `Orden ${orderId}`,
                installments: formData.installments,
                payment_method_id: formData.payment_method_id,
                issuer_id: formData.issuer_id,
                payer: {
                    email: formData.payer.email,
                    identification: formData.payer.identification,
                },
                external_reference: orderId,
                ...(process.env.BACKEND_URL?.startsWith('https://') && {
        notification_url: `${process.env.BACKEND_URL}/payments/webhook`,
    }),
            },
        })
        } catch (error) {
            console.error('Error al crear pago en MP:', error);
            throw new BadGatewayException(
                'No pudimos procesar el pago en este momento. Intentá de nuevo en unos minutos.',
            );
        }
    

        // Monto real que se le cobró en la tarjeta (puede incluir interés por cuotas)
        const totalPaid = result.transaction_details?.total_paid_amount ?? Number(order.total);

        // Guardamos el registro del pago
        const paymentRecord = this.paymentsRepository.create({
            order:              order,
            method:             mapMethod(result.payment_type_id ?? ''),
            status:             mapStatus(result.status ?? ''),
            cardBrand:          result.payment_method_id,
            amount:             totalPaid,
            installments:       result.installments,
            installmentsAmount: result.transaction_details?.installment_amount,
            transactionId:      String(result.id),
            mpPaymentId:        String(result.id),
            paidAt:             result.status === 'approved' ? new Date() : undefined,
        });
        await this.paymentsRepository.save(paymentRecord);

        // Actualizamos el estado de la orden según lo que respondió MP
    const response = {
            status: result.status,            // 'approved' | 'rejected' | 'in_process'
            statusDetail: result.status_detail,
            paymentId: result.id,
            totalPaid,
            installments: result.installments,
            installmentsAmount: result.transaction_details?.installment_amount,
        };

    if (result.status === 'approved') {
        // solo confirma si la orden sigue pendiente (evita la carrera con el cron)
        const updated = await this.orderRepository.update(
            { id: orderId, state: stateEnum.PENDIENTE },
            { state: stateEnum.CONFIRMADO },
        );

        if (updated.affected === 0) {
            // la orden se canceló mientras se procesaba el pago: el stock ya se devolvió
            await this.emailService.sendAdminLatePaymentAlert(order, String(result.id));
            await this.emailService.sendPaymentApprovedNeedsContact(order);
            return response
        }

    if (!order.confirmationEmailSentAt) {
        await this.emailService.sendPaymentConfirmation(order);
        await this.orderRepository.update(orderId, { confirmationEmailSentAt: new Date() });
    }
    } else if (result.status === 'rejected') {
            const cancelled = await this.restoreStockAndCancel(orderId, cancelReasonEnum.RECHAZADA); // repone el stock
            if (cancelled) await this.emailService.sendPaymentRejection(order); // avisa al cliente
        } else if (result.status === 'in_process') {
            await this.emailService.sendPaymentUnderReview(order); // avisa que está en revisión
        }
        // Si es 'in_process', la orden queda pendiente: la resuelve el webhook después

        return response;

    }

    @Cron(CronExpression.EVERY_MINUTE)
    async cancelStaleOrders() {
        const limiteSinPago = new Date(Date.now() - 60 * 60 * 1000)          // 60 min
        //const limiteSinPago = new Date(Date.now() - 2 * 60 * 1000)

        const limiteEnRevision = new Date(Date.now() - 72 * 60 * 60 * 1000) // 72 hs
        //const limiteEnRevision = new Date(Date.now() - 2 * 60  * 1000)

        // Caso 1: nunca hubo ni un intento de pago (carrito abandonado)
        const sinPago = await this.orderRepository
            .createQueryBuilder('order')
            .leftJoin('order.payments', 'payment')
            .where('order.state = :pendiente', { pendiente: stateEnum.PENDIENTE })
            .andWhere('order.createdAt < :limite', { limite: limiteSinPago })
            .andWhere('payment.id IS NULL')
            .getMany();

         // Caso 2: hay un Payment en revisión de MP (in_process) que ya pasó el margen
        const enRevision = await this.orderRepository
            .createQueryBuilder('order')
            .innerJoin('order.payments', 'payment')
            .where('order.state = :pendiente', { pendiente: stateEnum.PENDIENTE })
            .andWhere('payment.createdAt < :limite', { limite: limiteEnRevision })
            .andWhere('payment.status = :statusPendiente', { statusPendiente: statusEnum.PENDIENTE })
            .getMany();  
            
        let canceladas = 0;

        for (const order of sinPago) {
            try {
                const cancelled = await this.restoreStockAndCancel(order.id, cancelReasonEnum.ABANDONADA);
                if (cancelled) canceladas++;
            } catch (err) {
                console.error(`Error cancelando orden ${order.id}`, err);
            }
        }

        for (const order of enRevision) {
            try {
            const cancelled = await this.restoreStockAndCancel(order.id, cancelReasonEnum.VENCIDA_EN_REVISION);
            if (!cancelled) continue;
            canceladas++;
            await this.emailService.sendAdminReviewTimeoutAlert(order);
            await this.emailService.sendPaymentTimeoutNotice(order);
        } catch (err) {
            console.error(`Error cancelando orden ${order.id}`, err);
        }
        }

        if (canceladas > 0) {
            console.log(`Canceladas ${canceladas} órdenes vencidas, stock repuesto`);
        }
    }

    async handleWebhook(body: MercadoPagoWebhookBody, query: MercadoPagoWebhookQuery) {
        console.log('🔔 Webhook recibido:', { body, query });

        // El id puede venir en el body o en el query, según el tipo de notificación
        const paymentId = query['data.id'] || body?.data?.id;
        const type = query['type'] || body?.type;

        // Solo nos interesan notificaciones de pago (MP también manda otros tipos, como 'merchant_order')
        if (type !== 'payment' || !paymentId) {
            return { received: true }; // igual respondemos 200, no es un error
        }

        // PASO CLAVE: no confiamos en el body, consultamos el pago real a la API de MP
        const payment = new Payment(this.client);
        const paymentData = await payment.get({ id: paymentId });

        const orderId = paymentData.external_reference;
        if (!orderId) return { received: true };

        const order = await this.orderRepository.findOne({ where: { id: orderId } });
        if (!order) return { received: true };

        // Idempotencia: si ya está confirmada, no reprocesamos
        if (order.state === stateEnum.CONFIRMADO && paymentData.status === 'approved') {
            return { received: true };
        }

        // Guardamos/actualizamos el registro de pago con los datos reales
        const existingPayment = await this.paymentsRepository.findOne({
            where: { mpPaymentId: String(paymentData.id) },
        });

        const totalPaid = paymentData.transaction_details?.total_paid_amount ?? Number(order.total);

        if (existingPayment) {
            existingPayment.status = mapStatus(paymentData.status ?? '');
            existingPayment.amount = totalPaid;
            existingPayment.cardBrand = paymentData.payment_method_id ?? existingPayment.cardBrand;
            existingPayment.paidAt = paymentData.status === 'approved' ? new Date() : existingPayment.paidAt;
            await this.paymentsRepository.save(existingPayment);
        } else {
            const newPayment = this.paymentsRepository.create({
                order,
                method: mapMethod(paymentData.payment_type_id ?? ''),
                status: mapStatus(paymentData.status ?? ''),
                cardBrand: paymentData.payment_method_id,
                amount: totalPaid,
                installments: paymentData.installments,
                installmentsAmount: paymentData.transaction_details?.installment_amount,
                transactionId: String(paymentData.id),
                mpPaymentId: String(paymentData.id),
                paidAt: paymentData.status === 'approved' ? new Date() : undefined,
            });
            await this.paymentsRepository.save(newPayment);
        }

        // Actualizamos el estado de la orden
        if (paymentData.status === 'approved') {
            // solo confirma si la orden sigue pendiente
            const updated = await this.orderRepository.update(
                { id: orderId, state: stateEnum.PENDIENTE },
                { state: stateEnum.CONFIRMADO },
            );

            if (updated.affected === 0) {
                // no estaba pendiente (se había cancelado): pago tardío
                await this.emailService.sendAdminLatePaymentAlert(order, String(paymentData.id));
                await this.emailService.sendPaymentApprovedNeedsContact(order);
                return { received: true };
            }

            // Evitar reenviar el mail si el webhook llega duplicado
            if (!order.confirmationEmailSentAt) {
                await this.emailService.sendPaymentConfirmation(order);
                await this.orderRepository.update(orderId, { confirmationEmailSentAt: new Date() });
            }
            await this.emailService.sendAdminOrderReadyToShip(order);
        } else if (paymentData.status === 'rejected') {
            const cancelled = await this.restoreStockAndCancel(orderId, cancelReasonEnum.RECHAZADA);
            if (cancelled) {
                await this.emailService.sendPaymentRejection(order);
                await this.emailService.sendAdminOrderRejectedAfterReview(order);
            }
        }

        return { received: true };
    }

    private async restoreStockAndCancel(orderId: string,  reason: cancelReasonEnum): Promise<boolean> {
        return this.dataSource.transaction(async (manager) => {
            // solo cancela si sigue pendiente; si no, otro proceso ya la resolvió
            const res = await manager.update(
                Order,
                { id: orderId, state: stateEnum.PENDIENTE },
                { state: stateEnum.CANCELADO, cancelReason: reason },
            );
            if (res.affected === 0) return false;

            const order = await manager.findOne(Order, {
                where: { id: orderId },
                relations: ['orderDetail', 'orderDetail.variant'],
            });
            if (!order) return false;

            for (const detail of order.orderDetail) {
                // incremento atómico en la base
                await manager.increment(ProductVariants, { id: detail.variant.id }, 'stock', detail.quantity);
            }
            return true;
        });
    }
}