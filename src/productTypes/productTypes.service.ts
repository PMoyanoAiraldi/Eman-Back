import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { ProductTypes } from "./productTypes.entity";
import { Repository } from "typeorm";
import { CreateProductTypeDto } from "./dto/create-productType.dto";
import { UpdateProductTypeDto } from "./dto/update-productType.dto";
import { normalizeName } from "src/utils/normalize-name";

@Injectable()
export class ProductTypesService {
    constructor(
    @InjectRepository(ProductTypes)
        private readonly productTypesRepository: Repository<ProductTypes>,
    ) { }

    async createProductType(createProductTypeDto: CreateProductTypeDto): Promise<ProductTypes>{
        const name = createProductTypeDto.name?.trim();

        if (!name) {
            throw new BadRequestException('El nombre es obligatorio.');
        }

        await this.checkDuplicate(name);
                
        const productTypes = this.productTypesRepository.create({ name });
        
        
        return this.productTypesRepository.save(productTypes);
    }

    async getAllProductTypes(): Promise <ProductTypes[]>{
        return await this.productTypesRepository.find();
    }
                
    async getAllProductTypesActive(): Promise<ProductTypes[]> {
        return this.productTypesRepository.find({
            where: { state: true },
            order: { name: 'ASC' }
        });
    }
        
    async getProductTypes(id: string): Promise<ProductTypes>{
        const productTypes = await this.productTypesRepository.findOne({ where: { id } });
            if (!productTypes) {
                throw new NotFoundException(`Tipo de producto con ID ${id} no encontrado`);
            }
                return productTypes;
        }

    async getProductTypesActive(id: string): Promise<ProductTypes> {
        const productTypes = await this.productTypesRepository.findOne({ where: { id } });
            if (!productTypes || !productTypes.state) {
                throw new NotFoundException(`Tipo de producto con ID ${id} no encontrado`);
            }
                return productTypes;
        }
        
    async updateState(id: string, state: boolean): Promise<ProductTypes> {
        const productTypes = await this.getProductTypes(id);
        productTypes.state = state;
            return this.productTypesRepository.save(productTypes);
    }

    async updateProductTypes(id: string, updateProductTypeDto: UpdateProductTypeDto): Promise<ProductTypes> {
        const productType = await this.getProductTypes(id); //reutilizamos método de búsqueda 
        const newName = updateProductTypeDto.name?.trim();
                
            if (!updateProductTypeDto.name) {
                throw new BadRequestException('No se proporcionaron datos para actualizar el tipo de producto.');
            }
                        
                if (!newName) {
                throw new BadRequestException('No se proporcionaron datos para actualizar el tipo de producto.');
            }

            if (productType.name === newName) {
                throw new BadRequestException(`El nombre "${newName}" es igual al actual`);
            }

            await this.checkDuplicate(newName, id);

            productType.name = newName;
                
            return this.productTypesRepository.save(productType);
    }

        private async checkDuplicate(name: string, excludeId?: string): Promise<void> {
        const productTypes = await this.productTypesRepository.find();

        const duplicate = productTypes.find(
            (t) => t.id !== excludeId && normalizeName(t.name) === normalizeName(name),
        );

        if (duplicate) {
            const hidden = duplicate.state ? '' : ' (está oculto, podés volver a activarlo)';
            throw new BadRequestException(`Ya existe el tipo de producto "${duplicate.name}"${hidden}.`);
        }
    }
    
}