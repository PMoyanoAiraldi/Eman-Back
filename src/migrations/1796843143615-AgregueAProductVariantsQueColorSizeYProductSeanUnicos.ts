import { MigrationInterface, QueryRunner } from "typeorm";

export class AgregueAProductVariantsQueColorSizeYProductSeanUnicos1796843143615 implements MigrationInterface {
    name = 'AgregueAProductVariantsQueColorSizeYProductSeanUnicos1796843143615'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product_variants" ADD CONSTRAINT "UQ_819d317d3010bd3a71c5dd1a2c3" UNIQUE ("productId", "sizeId", "colorId")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product_variants" DROP CONSTRAINT "UQ_819d317d3010bd3a71c5dd1a2c3"`);
    }

}
