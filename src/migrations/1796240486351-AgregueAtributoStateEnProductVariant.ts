import { MigrationInterface, QueryRunner } from "typeorm";

export class AgregueAtributoStateEnProductVariant1796240486351 implements MigrationInterface {
    name = 'AgregueAtributoStateEnProductVariant1796240486351'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product_variants" ADD "state" boolean NOT NULL DEFAULT true`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product_variants" DROP COLUMN "state"`);
    }

}
