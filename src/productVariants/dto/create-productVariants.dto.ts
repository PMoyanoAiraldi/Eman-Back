import { IsInt, IsUUID, Min } from "class-validator";

export class CreateProductVariantsDto {
    @IsInt()
    @Min(0)
    stock: number;

    @IsUUID()
    sizeId: string;

    @IsUUID()
    productId: string;

    @IsUUID()
    colorId: string
}