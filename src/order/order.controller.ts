import { Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiSecurity, ApiTags } from "@nestjs/swagger";
import { OrderService } from "./order.service";
import { CreateOrderDto } from "./dto/create-order.dto";
import { JwtAuthGuard } from "src/auth/guards/jwt-auth.guard";
import { RolesGuard } from "src/auth/guards/roles.guard";
import { Roles } from "src/auth/decorators/roles.decorator";
import { rolEnum, Users } from "src/users/users.entity";
import { shippingTypeEnum, stateEnum, withdrawalStatusEnum } from "./order.entity";
import { OptionalJwtAuthGuard } from "src/auth/guards/optional-jwt-auth.guard";
import { FileInterceptor } from "@nestjs/platform-express";
import { CreateWithdrawalDto } from "./dto/create-withdrawal.dto";

interface RequestWithUser extends Request {
    user?: Users;
}

@ApiTags('Order')
@Controller("order")
export class OrderController {
    constructor(
        private readonly orderService: OrderService,
    ) { }

    @Post()
    @ApiOperation({ summary: 'Crear una nueva orden - Público (guest o usuario)' })
    @ApiResponse({ status: 201, description: 'Orden creada correctamente' })
    @ApiResponse({ status: 400, description: 'Stock insuficiente o datos inválidos' })
    @ApiResponse({ status: 404, description: 'Variante o producto no encontrado' })
    @HttpCode(HttpStatus.CREATED)
    @ApiBody({
        description: 'Datos para crear la orden',
        schema: {
            type: 'object',
            required: ['guestName', 'guestEmail', 'guestPhone', 'shippingType', 'items'],
            properties: {
                guestName:      { type: 'string', example: 'Paula García' },
                guestEmail:     { type: 'string', example: 'paula@gmail.com' },
                guestPhone:     { type: 'string', example: '3493123456' },
                streetName:     { type: 'string', example: 'Entre Rios' },
                streetNumber:   { type: 'string', example: '123' },
                floor:          { type: 'string', example: 'EJ: 2' },
                apartment:      { type: 'string', example: 'EJ B' },
                city:           { type: 'string', example: 'Galvez' },
                provinceCode:   { type: 'string', example: 'S' },
                zipCode:        { type: 'string', example: '2255' },
                shippingType:   { type: 'string', enum: ['coordinado', 'correo_argentino'] },
                deliveryType:   { type: 'string', enum: ['domicilio', 'sucursal'], description: 'Solo aplica si shippingType es correo_argentino' },
                agencyCode:     { type: 'string', example: 'B0107', description: 'Solo si deliveryType es sucursal' },
                agencyName:     { type: 'string', example: 'Monte Grande' },
                agencyAddress:  { type: 'string', example: 'Vicente López 448' },
                agencyCity:     { type: 'string', example: 'Monte Grande' },
               // discountAmount: { type: 'number', example: 0 },
                items: {
                    type: 'array',
                    items: {
                        type: 'object',
                        required: ['productId', 'variantId', 'productName', 'quantity', 'unitPrice'],
                        properties: {
                            productId:   { type: 'string', example: 'uuid-del-producto' },
                            variantId:   { type: 'string', example: 'uuid-de-la-variante' },
                            productName: { type: 'string', example: 'Cardigan de hilo' },
                            quantity:    { type: 'number', example: 1 },
                        }
                    }
                }
            }
        }
    })
    @UseGuards(OptionalJwtAuthGuard) // guard custom que no rompe si no hay token
    create(@Body() createOrderDto: CreateOrderDto, @Req() req: RequestWithUser) {
        console.log('req.user:', req.user);
        const userId = req.user?.id ?? null;
        return this.orderService.createOrder(createOrderDto, userId)
    }

    @Post('withdrawal')
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Botón de arrepentimiento - Público (sin login)' })
    @ApiResponse({ status: 201, description: 'Solicitud registrada' })
    @ApiResponse({ status: 404, description: 'Pedido no encontrado o email no coincide' })
    requestWithdrawal(@Body() dto: CreateWithdrawalDto) {
        return this.orderService.requestWithdrawal(dto);
    }

    @Get()
    @ApiOperation({ summary: 'Obtener todas las órdenes - Solo Admin' })
    @ApiResponse({ status: 200, description: 'Lista de órdenes' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    findAll(
        @Query('state') state?: string,
        @Query('shippingType') shippingType?: string,
        @Query('labelStatus') labelStatus?: string,
        @Query('dateFrom') dateFrom?: string,
        @Query('dateTo') dateTo?: string,
        @Query('search') search?: string,
        @Query('withdrawal') withdrawal?: boolean
    ) {
        return this.orderService.getAllOrders({
            states: state ? (state.split(',') as stateEnum[]) : undefined,
            shippingTypes: shippingType ? (shippingType.split(',') as shippingTypeEnum[]) : undefined,
            labelStatuses: labelStatus ? (labelStatus.split(',') as ('generated' | 'pending' | 'na')[]) : undefined,
            dateFrom,
            dateTo,
            search,
            withdrawal
        })
    }

    @Get('user/:userId')
    @ApiOperation({ summary: 'Obtener las órdenes de un usuario logueado' })
    @UseGuards(JwtAuthGuard)
    @ApiSecurity('bearer')
    getOrdersByUser(@Param('userId', ParseUUIDPipe) userId: string, @Req() req: RequestWithUser) {
        if (req.user?.id !== userId) {
            throw new ForbiddenException('No podés ver las compras de otro usuario');
        }
        return this.orderService.getOrdersByUser(userId);
    }

    @Get(':id')
    @ApiOperation({ summary: 'Obtener una orden por ID - Solo Admin' })
    @ApiResponse({ status: 200, description: 'Orden encontrada' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    findOne(@Param('id', ParseUUIDPipe) id: string) {
        return this.orderService.getOrderById(id)
    }

    @Get(':id/status')
    @ApiOperation({ summary: 'Estado público de una orden (para retomar el checkout)' })
    async getOrderStatus(@Param('id', ParseUUIDPipe) id: string) {
        const order = await this.orderService.getOrderById(id)
        return { id: order.id, state: order.state, total: order.total }
    }

    @Patch(':id/state')
    @ApiOperation({ summary: 'Cambiar estado de la orden - Solo Admin' })
    @ApiResponse({ status: 200, description: 'Estado actualizado correctamente' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    @ApiBody({
        description: 'Nuevo estado de la orden',
        schema: {
            type: 'object',
            required: ['state'],
            properties: {
                state: {
                    type: 'string',
                    enum: ['pendiente', 'confirmado', 'enviado', 'entregado', 'cancelado'],
                    example: 'confirmado'
                },
                trackingNumber: { type: 'string', example: '000500076393019A3G0C701' }
            }
        }
        })
    updateState(
        @Param('id') id: string,
        @Body('state') state: stateEnum,
        @Body('trackingNumber') trackingNumber?: string,
    ) {
        return this.orderService.updateState(id, state, trackingNumber)
    }

    @Patch(':id/withdrawal')
    @ApiOperation({ summary: 'Actualizar el estado de un arrepentimiento - Solo Admin' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    updateWithdrawal(
        @Param('id', ParseUUIDPipe) id: string,
        @Body('status') status: withdrawalStatusEnum,
        @Body('note') note?: string,
    ) {
        return this.orderService.updateWithdrawalStatus(id, status, note);
    }

    @Get('mine/:id/summary')
    @ApiOperation({ summary: 'Resumen de una orden propia - Requiere login' })
    @ApiResponse({ status: 200, description: 'Resumen de la orden' })
    @ApiResponse({ status: 403, description: 'La orden no pertenece al usuario logueado' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    @UseGuards(JwtAuthGuard)
    @ApiSecurity('bearer')
    getMyOrderSummary(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
        return this.orderService.getOrderSummary(id, req.user?.id)
    }

    @Get(':id/summary')
    @ApiOperation({ summary: 'Resumen de una orden - Público (para pantalla de confirmación)' })
    @ApiResponse({ status: 200, description: 'Resumen de la orden' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    findSummary(@Param('id', ParseUUIDPipe) id: string) {
        return this.orderService.getOrderSummary(id)
    }

    @Post(':id/cancel')
    @ApiOperation({ summary: 'Cancelar una orden pendiente y reponer stock - Público (checkout abandonado)' })
    @ApiResponse({ status: 200, description: 'Orden cancelada correctamente' })
    @ApiResponse({ status: 400, description: 'La orden no está en estado pendiente' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    cancelOrder(@Param('id', ParseUUIDPipe) id: string) {
        return this.orderService.cancelOrder(id);
    }

    @Post(':id/shipping-label')
    @ApiOperation({ summary: 'Generar etiqueta de envío en MiCorreo - Solo Admin' })
    @ApiResponse({ status: 200, description: 'Envío importado correctamente a MiCorreo' })
    @ApiResponse({ status: 400, description: 'La orden no es de Correo Argentino o ya tiene envío importado' })
    @ApiResponse({ status: 404, description: 'Orden no encontrada' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    generateShippingLabel(@Param('id', ParseUUIDPipe) id: string) {
        return this.orderService.generateShippingLabel(id);
    }

    @Post(':id/invoice')
    @ApiOperation({ summary: 'Subir factura de una orden y enviarla si ya fue despachada - Solo Admin' })
    @ApiResponse({ status: 200, description: 'Factura subida (y enviada si correspondía)' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    @ApiConsumes('multipart/form-data')
    @UseInterceptors(FileInterceptor('file'))
    uploadInvoice(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File) {
        return this.orderService.uploadInvoice(id, file);
    }

    @Post(':id/invoice/send')
    @ApiOperation({ summary: 'Enviar por mail la factura ya subida (reenvío o NC) - Solo Admin' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles(rolEnum.ADMIN, rolEnum.DEVELOPER)
    @ApiSecurity('bearer')
    sendInvoiceManually(@Param('id', ParseUUIDPipe) id: string) {
        return this.orderService.sendInvoiceManually(id);
    }

}