import { IsInt, Min } from "class-validator";

export class UpdateStockProductVariantsDto {
    @IsInt()
    @Min(0)
    stock: number;

}