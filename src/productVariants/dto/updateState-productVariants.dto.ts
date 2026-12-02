import { IsBoolean } from "class-validator";

export class UpdateStateProductVariantsDto {
    @IsBoolean()
    state: boolean;
}