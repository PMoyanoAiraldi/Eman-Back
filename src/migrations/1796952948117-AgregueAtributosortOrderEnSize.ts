import { MigrationInterface, QueryRunner } from "typeorm";

export class AgregueAtributosortOrderEnSize1796952948117 implements MigrationInterface {
    name = 'AgregueAtributosortOrderEnSize1796952948117'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sizes" ADD "sortOrder" integer NOT NULL DEFAULT '0'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sizes" DROP COLUMN "sortOrder"`);
    }

}
