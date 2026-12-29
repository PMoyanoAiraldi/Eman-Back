import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brands } from './brands.entity';
import {  Repository } from 'typeorm';
import { CreateBrandDto } from './dto/create-brand.dto';
import { UpdateBrandDto } from './dto/update-brand.dto';
import { normalizeText } from 'src/utils/normalize-name';

@Injectable()
export class BrandsService {
    constructor(
    @InjectRepository(Brands)
        private readonly brandsRepository: Repository<Brands>,
    ) { }

    async createBrands(createBrandDto: CreateBrandDto): Promise<Brands>{
        const name = createBrandDto.name?.trim();

        if (!name) {
            throw new BadRequestException('El nombre es obligatorio.');
        }

        await this.checkDuplicate(name);

        const brand = this.brandsRepository.create({ name });
        return this.brandsRepository.save(brand);
    }

    async getAllBrands(): Promise <Brands[]>{
        return await this.brandsRepository.find();
    }

    async getAllActive(): Promise<Brands[]> {
        return this.brandsRepository.find({
            where: { state: true },
            order: { name: 'ASC' }
        });
    }

    async getBrand(id: string): Promise<Brands>{
        const brand = await this.brandsRepository.findOne({ where: { id } });
            if (!brand) {
                throw new NotFoundException(`Marca con ID ${id} no encontrada`);
        }
            return brand;
        }

    async getBrandActive(id: string): Promise<Brands> {
        const brand = await this.brandsRepository.findOne({ where: { id } });
            if (!brand || !brand.state) {
                throw new NotFoundException(`Marca con ID ${id} no encontrada`);
            }
                return brand;
        }

    async updateState(id: string, state: boolean): Promise<Brands> {
        const brand = await this.getBrand(id);
        brand.state = state;
        return this.brandsRepository.save(brand);
    }
    
    async updateBrand(id: string, updateBrandDto: UpdateBrandDto): Promise<Brands> {
        const brand = await this.getBrand(id); //reutilizamos método de búsqueda 
        
        const newName = updateBrandDto.name?.trim();

            if (!newName) {
                throw new BadRequestException('No se proporcionaron datos para actualizar la marca.');
            }

            if (brand.name === newName) {
                throw new BadRequestException(`El nombre "${newName}" es igual al actual`);
            }

            await this.checkDuplicate(newName, id);

            brand.name = newName;
            return this.brandsRepository.save(brand);
        }

    private async checkDuplicate(name: string, excludeId?: string): Promise<void> {
        const brands = await this.brandsRepository.find();

        const duplicate = brands.find(
            (b) => b.id !== excludeId && normalizeText(b.name) === normalizeText(name),
        );

        if (duplicate) {
            const hidden = duplicate.state ? '' : ' (está oculta, podés volver a activarla)';
            throw new BadRequestException(`Ya existe la marca "${duplicate.name}"${hidden}.`);
        }
    }

    }
