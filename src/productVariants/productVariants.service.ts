import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, MoreThan, QueryFailedError, Repository } from "typeorm";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ProductVariants } from "./productVariants.entity";
import { Products } from "src/products/products.entity";
import { Sizes } from "src/sizes/sizes.entity";
import { CreateProductVariantsDto } from "./dto/create-productVariants.dto";
import { Colors } from "src/colors/colors.entity";
import { UpdateStockProductVariantsDto } from "./dto/updateStock-productVariants.dto";
import { UpdateStateProductVariantsDto } from "./dto/updateState-productVariants.dto";


@Injectable()
export class ProductVariantsService {
    constructor(
        @InjectRepository(ProductVariants)
            private readonly productVariantsRepository: Repository<ProductVariants>,
        @InjectRepository(Products)
            private readonly productsRepository: Repository<Products>,
        @InjectRepository(Sizes)
            private readonly sizesRepository: Repository<Sizes>,
        @InjectRepository(Colors)
            private readonly colorsRepository: Repository<Colors>    
    ) { }

    async addVariants(createProductVariantsDto: CreateProductVariantsDto): Promise <ProductVariants>{
        const { productId, sizeId, colorId, stock } = createProductVariantsDto;

        const product = await this.productsRepository.findOne({ where:{ id: productId }})
        if(!product){
            throw new NotFoundException('Producto no encontrado')
        }

        const size = await this.sizesRepository.findOne({ where: { id: sizeId}})
        if(!size){
            throw new NotFoundException('Talle no encontrado')
        }

        const color = await this.colorsRepository.findOne({ where: { id: colorId}})
        if(!color){
            throw new NotFoundException('Color no encontrado')
        }

        // Verificamos que no exista esa variante para ese producto
        const existing = await this.productVariantsRepository.findOne({
            where:{
                product: {id: productId},
                size: {id: sizeId},
                color: {id: colorId}
            }
        });

        if (existing) {
            if (existing.state) throw new BadRequestException('Esa variante ya existe para este producto');
            existing.state = true;
            existing.stock = stock;
            return this.productVariantsRepository.save(existing);
        }

        const productVariants = this.productVariantsRepository.create({ product, size, color, stock });
        try {
            return await this.productVariantsRepository.save(productVariants);
        } catch (err) {
        if (err instanceof QueryFailedError && (err.driverError as { code?: string }).code === '23505') {
            throw new BadRequestException('Esa variante ya existe para este producto');
        }
        throw err;
        }

}

    async updateStock(id: string, updateStockProductVariantsDto: UpdateStockProductVariantsDto): Promise<ProductVariants>{
        const productVariants = await this.productVariantsRepository.findOne({where: {id}});
            if (!productVariants) throw new NotFoundException('Variante de producto no encontrado');
        
            productVariants.stock = updateStockProductVariantsDto.stock;
            return this.productVariantsRepository.save(productVariants);
            
    }


    async updateState(id: string, { state }: UpdateStateProductVariantsDto): Promise<ProductVariants> {
        const variant = await this.productVariantsRepository.findOne({ where: { id } });
        if (!variant) throw new NotFoundException('Variante de producto no encontrada');
        variant.state = state;
        return this.productVariantsRepository.save(variant);
    }

    async getVariantsByProduct(productId: string): Promise<ProductVariants[]>{
        const productVariants = await this.productVariantsRepository.find({
                where: { 
                    product: { id: productId },
                    state: true,
                },
                relations: ['size', 'color'],
                order: { size: { name: 'ASC' } }
            })
                return productVariants;
            }
    
    async getVariantsByFilters(sizeId?: string, colorId?: string): Promise<ProductVariants[]> {
    const where: FindOptionsWhere<ProductVariants>  = { stock: MoreThan(0), state: true  }; //solo los que tiene stock y activos
    //FindOptionsWhere, sirve porque typeorm sabe que propiedades traer o sea filtrar sin decirle

        if (sizeId) where.size = { id: sizeId };
        if (colorId) where.color = { id: colorId };

        return  await this.productVariantsRepository.find({
            where,
            relations: ['product', 'product.images', 'size', 'color'],
        });
    }

    async removeVariant(id: string): Promise<void> {
        const variant = await this.productVariantsRepository.findOne({ where: { id } });
        if (!variant) throw new NotFoundException('Variante de producto no encontrada');

        try {
            await this.productVariantsRepository.delete(id);
        } catch (err) {
            // 23503 = violación de foreign key: la variante está en alguna orden
            if (err instanceof QueryFailedError && (err.driverError as { code?: string }).code === '23503') {
                variant.state = false;
                await this.productVariantsRepository.save(variant);
                return;
            }
            throw err;
        }
    }
}