import { Colors } from "../colors/colors.entity";
import { Products } from "../products/products.entity";
import { Sizes } from "../sizes/sizes.entity";
import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique } from "typeorm";
import { OrderDetail } from "../orderDetail/orderDetail.entity";

@Entity({ name: 'product_variants' })
@Unique(['product', 'size', 'color'])
export class ProductVariants {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ default: 0})
    stock: number;

    @Column({ type: 'boolean', default: true })
    state: boolean;

    @ManyToOne(() => Products, (product) => product.variants, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'productId' })
    product: Products;

    @ManyToOne(() => Sizes, (size) => size.variants)
    @JoinColumn({ name: 'sizeId' })
    size: Sizes;

    @ManyToOne(() => Colors, (color) => color.variants)
    @JoinColumn({ name: 'colorId' })
    color: Colors;

    @OneToMany(() => OrderDetail, (orderDetail) => orderDetail.variant)
    orderDetails: OrderDetail[];

}