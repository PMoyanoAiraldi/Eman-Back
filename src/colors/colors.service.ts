import { InjectRepository } from "@nestjs/typeorm";
import { Colors } from "./colors.entity";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Repository } from "typeorm";
import { CreateColorDto } from "./dto/create-color.dto";
import { UpdateColorDto } from "./dto/update-color.dto";
import { normalizeText } from "src/utils/normalize-name";

@Injectable()
export class ColorsService {
    constructor(
    @InjectRepository(Colors)
        private readonly colorsRepository: Repository<Colors>,
    ) {}

    async create(createColorDto: CreateColorDto): Promise<Colors> {
        const name = createColorDto.name?.trim();
        const hex = createColorDto.hex?.trim().toLowerCase();

        if (!name || !hex) {
            throw new BadRequestException('El nombre y el color son obligatorios.');
        }

        await this.checkDuplicate(name, hex);

        const color = this.colorsRepository.create({ ...createColorDto, name, hex });
        return this.colorsRepository.save(color);
    }

    async findAll(): Promise<Colors[]> {
        return await this.colorsRepository.find();
    }

    async getColor(id: string): Promise<Colors>{
        const color = await this.colorsRepository.findOne({ where: { id } });
            if (!color) {
                throw new NotFoundException(`Color con ID ${id} no encontrado`);
            }
            return color;
        }

    async getAllColorsActive(): Promise<Colors[]> {
        return await this.colorsRepository.find({
            where: { state: true },
            order: { name: 'ASC' }
        });
    }

    async getColorActive(id: string): Promise<Colors> {
        const color = await this.colorsRepository.findOne({ where: { id } });
            if (!color || !color.state) {
                throw new NotFoundException(`Color con ID ${id} no encontrado`);
            }
            return color;
    }

    async update(id: string, updateColorDto: UpdateColorDto): Promise<Colors> {
        const color = await this.getColor(id);
        const name = updateColorDto.name?.trim() || color.name;
        const hex = updateColorDto.hex?.trim().toLowerCase() || color.hex;

        await this.checkDuplicate(name, hex, id);

            Object.assign(color, updateColorDto, { name, hex });
            return await this.colorsRepository.save(color);
        }

    async updateState(id: string, state: boolean): Promise<Colors> {
                const color = await this.getColor(id);
                color.state = state;
                return this.colorsRepository.save(color);
            }

    async remove(id: string): Promise<void> {
        const color = await this.colorsRepository.findOne({ 
            where: { id },
            relations: ['variants'],
        });
        if (!color) throw new NotFoundException('Color no encontrado');

        if (color.variants.length > 0) {
            throw new BadRequestException('El color está en uso en productos. Podés ocultarlo.');
        }

        await this.colorsRepository.remove(color);
    }

    private async checkDuplicate(name: string, hex: string, excludeId?: string): Promise<void> {
        const others = (await this.colorsRepository.find()).filter((c) => c.id !== excludeId);

        const sameName = others.find((c) => normalizeText(c.name) === normalizeText(name));
            if (sameName) {
                const hidden = sameName.state ? '' : ' (está oculto, podés volver a activarlo)';
                throw new BadRequestException(`Ya existe el color "${sameName.name}"${hidden}.`);
            }

        const sameHex = others.find((c) => c.hex.toLowerCase() === hex.toLowerCase());
            if (sameHex) {
                throw new BadRequestException(`Ese tono ya está cargado como "${sameHex.name}".`);
            }
}
}