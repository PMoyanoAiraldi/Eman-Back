import { InjectRepository } from "@nestjs/typeorm";
import { Sizes } from "./sizes.entity";
import { Repository } from "typeorm";
import { BadRequestException,  Injectable, NotFoundException } from "@nestjs/common";
import { CreateSizeDto } from "./dto/create-size.dto";
import { UpdateSizeDto } from "./dto/update-size.dto";
import { normalizeText } from "src/utils/normalize-name";

@Injectable()
export class SizesService {
    constructor(
    @InjectRepository(Sizes)
        private readonly sizesRepository: Repository<Sizes>,
    ) { }

    async createSize(createSizeDto: CreateSizeDto): Promise<Sizes>{
            const name = createSizeDto.name?.trim().toUpperCase();

            if (!name) {
                throw new BadRequestException('El nombre es obligatorio.');
            }

            await this.checkDuplicate(name);

            const result = await this.sizesRepository
                .createQueryBuilder('s')
                .select('MAX(s.sortOrder)', 'max')
                .getRawOne<{ max: number | null }>();
                        
            const size = this.sizesRepository.create({
                name,
                sortOrder: (result?.max ?? -1) + 1,
            });
            
    
            return await this.sizesRepository.save(size);
        }

    async getAllSizes(): Promise <Sizes[]>{
            return this.sizesRepository.find({
            order: { sortOrder: 'ASC' },
        });
        }
        
    async getAllSizesActive(): Promise<Sizes[]> {
            return this.sizesRepository.find({
                where: { state: true },
                order: { sortOrder: 'ASC' }
            });
        }

    async getSize(id: string): Promise<Sizes>{
            const size = await this.sizesRepository.findOne({ where: { id } });
                if (!size) {
                    throw new NotFoundException(`Talle con ID ${id} no encontrado`);
            }
                return size;
            }
    
    async getSizeActive(id: string): Promise<Sizes> {
            const size = await this.sizesRepository.findOne({ where: { id } });
                if (!size || !size.state) {
                    throw new NotFoundException(`Talle con ID ${id} no encontrado`);
                }
                    return size;
            }
    
    async updateState(id: string, state: boolean): Promise<Sizes> {
            const size = await this.getSize(id);
            size.state = state;
            return this.sizesRepository.save(size);
        }

    async updateSize(id: string, updateSizeDto: UpdateSizeDto): Promise<Sizes> {
            const size = await this.getSize(id); //reutilizamos método de búsqueda 
            const newName = updateSizeDto.name?.trim().toUpperCase();
            
                if (!newName) {
                    throw new BadRequestException('No se proporcionaron datos para actualizar el talle.');
                }
                    
                if (size.name === newName) {
                    throw new BadRequestException(`El nombre "${newName}" es igual al actual`);
                }

                await this.checkDuplicate(newName, id);
    
                size.name = newName;
                return this.sizesRepository.save(size);
            }
    
    private async checkDuplicate(name: string, excludeId?: string): Promise<void> {
        const sizes = await this.sizesRepository.find();

        const duplicate = sizes.find(
            (s) => s.id !== excludeId && normalizeText(s.name) === normalizeText(name),
        );

        if (duplicate) {
            const hidden = duplicate.state ? '' : ' (está oculto, podés volver a activarlo)';
            throw new BadRequestException(`Ya existe el talle "${duplicate.name}"${hidden}.`);
        }
    }
    
}