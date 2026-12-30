import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Images } from "./images.entity";
import { Repository } from "typeorm";
import { Products } from "src/products/products.entity";
import { CloudinaryService } from "src/file-upload/cloudinary.service";

@Injectable()
export class ImagesService {
    constructor(
        @InjectRepository(Images)
        private readonly imagesRepository: Repository<Images>,
        @InjectRepository(Products)
        private readonly productsRepository: Repository<Products>,
        private readonly cloudinaryService: CloudinaryService
    ) { }

    async addImage(productId: string, file: Express.Multer.File): Promise<Images>{
        if (!file || !file.buffer || !file.originalname) {
            throw new Error('El archivo proporcionado no es válido');
        }

        const product = await this.productsRepository.findOne({ 
            where: { id: productId },
            relations: ['images']
            });
        if (!product) throw new NotFoundException('Producto no encontrado');

        const url = await this.cloudinaryService.uploadFile(
            file.buffer,
            'products',
            file.originalname
        )

        // Verificar que no exista ya esa URL para ese producto
        const existingImage = product.images.find(img => img.url === url);
        if (existingImage) {
            throw new BadRequestException('Esa imagen ya existe para este producto');
        }

        const isPrimary = !product.images.some(i => i.isPrimary);

        const newImage = this.imagesRepository.create({
            url,
            isPrimary,
            order: Math.max(-1, ...product.images.map(i => i.order)) + 1,
            state: true,
            product
        });

        return await this.imagesRepository.save(newImage);
    }


    async replaceImage(file: Express.Multer.File, imageId: string): Promise<{ imgUrl: string }> {
        if (!file || !file.buffer || !file.originalname) {
            throw new Error('El archivo proporcionado no es válido');
        }

        const image = await this.imagesRepository.findOne({ where: { id: imageId } });
        if (!image) throw new NotFoundException('Imagen no encontrada');

        
        const oldUrl = image.url;

        const url = await this.cloudinaryService.uploadFile(
            file.buffer,
            'products',
            file.originalname
        );

        image.url = url;
        await this.imagesRepository.save(image);

        await this.cloudinaryService.deleteFile(oldUrl).catch(
            err => console.error('Error al eliminar imagen anterior:', err)
        );

        return { imgUrl: url };
}

    async deleteImage(imageId: string): Promise<void> {
        const image = await this.imagesRepository.findOne({ 
            where: { id: imageId },
            relations: ['product', 'product.images']
        });
        if (!image) throw new NotFoundException('Imagen no encontrada');

        // 1. Borrar de Cloudinary primero
        await this.cloudinaryService.deleteFile(image.url);

        // 2. Si Cloudinary salió bien, tocamos la DB en una sola transacción:
        // se elimina la imagen y, si era la principal, la siguiente pasa a serlo.
        const nextImage = image.isPrimary
            ? [...image.product.images]
                .sort((a, b) => a.order - b.order)
                .find(img => img.id !== imageId && img.state)
            : undefined;

        await this.imagesRepository.manager.transaction(async (manager) => {
            await manager.remove(image);
            if (nextImage) {
                nextImage.isPrimary = true;
                await manager.save(nextImage);
            }
        });
    }


    async setPrimary(imageId: string): Promise<Images> {
        const image = await this.imagesRepository.findOne({ 
            where: { id: imageId },
            relations: ['product', 'product.images']
        });
        if (!image) throw new NotFoundException('Imagen no encontrada');

         // En una sola transacción: se quita la principal actual y se marca la nueva.
        // Así el producto nunca queda sin imagen principal si algo falla a mitad de camino.
        return this.imagesRepository.manager.transaction(async (manager) => {
            await manager.update(Images, { product: { id: image.product.id } }, { isPrimary: false });
            image.isPrimary = true;
            return manager.save(image);
        });
    }


    async getImagesByProduct(productId: string): Promise<Images[]> {
        return this.imagesRepository.find({
            where: { 
                product: { id: productId },
                state: true
            },
            order: { order: 'ASC' }
        });
    }

}
