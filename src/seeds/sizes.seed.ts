import { DataSource } from 'typeorm';
import { Sizes } from '../sizes/sizes.entity';
import { normalizeText } from 'src/utils/normalize-name';

export const seedSizes = async (dataSource: DataSource) => {
    const repository = dataSource.getRepository(Sizes);

    const sizes = [
        'Talle único', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL','XXXL',
        '1', '2', '3', '4', '5', '6', 
        '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45',
        '46', '47', '48', '49', '50', '51', '52', '53', '54',
    ];

    const all = await repository.find();

    for (const [index, name] of sizes.entries()) {
        const existing = all.find((s) => normalizeText(s.name) === normalizeText(name));

        if (!existing) {
            await repository.save(repository.create({ name, state: true, sortOrder: index }));
            console.log(`El talle "${name}" no existe y se insertará.`);
        } else if (existing.sortOrder !== index) {
            existing.sortOrder = index;
            await repository.save(existing);
            console.log(`El talle "${name}" ya existía, se actualizó su orden.`);
    }
    }
};