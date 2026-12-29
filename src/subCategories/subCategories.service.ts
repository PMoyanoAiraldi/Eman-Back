import { BadRequestException,  Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { SubCategories } from "./subCategories.entity";
import { Repository } from "typeorm";
import { CreateSubCategoryDto } from "./dto/create-subcategory.dto";
import { UpdateSubCategoryDto } from "./dto/update-subcategory.dto";
import { Categories } from "src/categories/categories.entity";
import { normalizeName } from "src/utils/normalize-name";

@Injectable()
export class SubCategoriesService {
    constructor(
    @InjectRepository(SubCategories)
        private readonly subCategoriesRepository: Repository<SubCategories>,
    @InjectRepository(Categories)
        private readonly categoriesRepository: Repository<Categories>
    ) { }

    async createSubCategories(createSubCategoryDto: CreateSubCategoryDto): Promise<SubCategories>{
                            
                // Verificar que la categoría padre existe
                const category = await this.categoriesRepository.findOne({ 
                    where: { id: createSubCategoryDto.categoryId } 
                });
                if (!category) {
                    throw new NotFoundException(`Categoría con ID ${createSubCategoryDto.categoryId} no encontrada`);
                }
                
                await this.checkDuplicate(createSubCategoryDto.name, category.id);
                
                const subcategory = this.subCategoriesRepository.create({
                    name: createSubCategoryDto.name.trim(),
                    category
                });
            
        
                return await this.subCategoriesRepository.save(subcategory);
            }
    
        async getAllSubCategories(): Promise <SubCategories[]>{
                return await this.subCategoriesRepository.find({ relations: ['category'] });
            }
            
        async getAllSubCategoriesActive(): Promise<SubCategories[]> {
                return this.subCategoriesRepository.find({
                    where: { state: true },
                    relations: ['category'],
                    order: { name: 'ASC' }
                });
            }

        async getSubCategoriesByCategory(categoryId: string): Promise<SubCategories[]> {
            return this.subCategoriesRepository.find({
                where: { 
                    category: { id: categoryId },
                    state: true 
                },
                relations: ['category'],
                order: { name: 'ASC' }
            });
        }
    
        async getSubCategory(id: string): Promise<SubCategories>{
                const subcategory = await this.subCategoriesRepository.findOne({ 
                    where: { id },
                    relations: ['category']
                });
                    if (!subcategory) {
                        throw new NotFoundException(`Subcategoría con ID ${id} no encontrada`);
                }
                    return subcategory;
                }
        
        async getSubCategoryActive(id: string): Promise<SubCategories> {
                const subcategory = await this.subCategoriesRepository.findOne({ 
                    where: { id },
                    relations: ['category']
                });
                    if (!subcategory || !subcategory.state) {
                        throw new NotFoundException(`Subcategoría con ID ${id} no encontrada`);
                    }
                        return subcategory;
                }
        
        async updateState(id: string, state: boolean): Promise<SubCategories> {
                const subcategory = await this.getSubCategory(id);
                subcategory.state = state;
                return this.subCategoriesRepository.save(subcategory);
            }
    
        async updateSubCategory(id: string, updateSubCategoryDto: UpdateSubCategoryDto): Promise<SubCategories> {
                const subcategory = await this.getSubCategory(id); //reutilizamos método de búsqueda 
                const newName = updateSubCategoryDto.name?.trim();

                if (!newName) {
                    throw new BadRequestException('No se proporcionaron datos para actualizar la subcategoría.');
                }

                if (subcategory.name === newName) {
                    throw new BadRequestException(`El nombre "${newName}" es igual al actual`);
                }

                await this.checkDuplicate(newName, subcategory.category.id, id);

                subcategory.name = newName;
                return this.subCategoriesRepository.save(subcategory);
                
        }
    
                async removeImage(id: string): Promise<SubCategories> {
                    const subcategory = await this.getSubCategory(id);
                    
                    if (!subcategory.imageUrl) {
                        throw new BadRequestException('La subcategoría no tiene imagen');
                    }
                    
                    subcategory.imageUrl = null;
                    return this.subCategoriesRepository.save(subcategory);
                }
        private async checkDuplicate(name: string, categoryId: string, excludeId?: string): Promise<void> {
            const subcategoriesInCategory = await this.subCategoriesRepository.find({
                where: { category: { id: categoryId } },
            });

            const duplicate = subcategoriesInCategory.find(
                (s) => s.id !== excludeId && normalizeName(s.name) === normalizeName(name),
            );

            if (duplicate) {
                const hidden = duplicate.state ? '' : ' (está oculta, podés volver a activarla)';
                throw new BadRequestException(`Ya existe la subcategoría "${duplicate.name}" en esa categoría${hidden}.`);
            }
        }


}