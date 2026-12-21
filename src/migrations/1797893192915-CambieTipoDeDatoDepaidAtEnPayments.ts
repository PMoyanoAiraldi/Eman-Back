import { MigrationInterface, QueryRunner } from "typeorm";

export class CambieTipoDeDatoDepaidAtEnPayments1797893192915 implements MigrationInterface {
    name = 'CambieTipoDeDatoDepaidAtEnPayments1797893192915'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "paidAt"`);
        await queryRunner.query(`ALTER TABLE "payments" ADD "paidAt" TIMESTAMP WITH TIME ZONE`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "paidAt"`);
        await queryRunner.query(`ALTER TABLE "payments" ADD "paidAt" date`);
    }

}
