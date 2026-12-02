import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RowDataPacket, OkPacket } from 'mysql2';

@Injectable()
export class FavoriteService {
	constructor(private db: DatabaseService) {}

	private pool = () => this.db.getPool();

	async getMine(userId: number) {
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			`SELECT favorite_id, product_id, variant_id FROM favorite
			 WHERE user_id = ? ORDER BY created_at DESC, favorite_id DESC`,
			[userId],
		);
		return rows;
	}

	// the variant must belong to the product
	private async checkVariant(productId: number, variantId: number) {
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			'SELECT 1 FROM product_variant WHERE variant_id = ? AND product_id = ?',
			[variantId, productId],
		);
		if (!rows.length) throw new BadRequestException('That color and size does not belong to this product.');
	}

	async add(userId: number, productId: number, variantId: number) {
		if (!productId || !variantId) throw new BadRequestException('product_id and variant_id are required.');
		await this.checkVariant(productId, Number(variantId));

		// saving the same variant twice does nothing
		await this.pool().execute(
			`INSERT INTO favorite (user_id, product_id, variant_id) VALUES (?, ?, ?)
			 ON DUPLICATE KEY UPDATE favorite_id = favorite_id`,
			[userId, productId, Number(variantId)],
		);
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			'SELECT favorite_id, product_id, variant_id FROM favorite WHERE user_id = ? AND variant_id = ?',
			[userId, Number(variantId)],
		);
		return rows[0];
	}

	// switch a saved item to another color/size of the same product
	async changeVariant(userId: number, id: number, variantId: number) {
		if (!variantId) throw new BadRequestException('variant_id is required.');

		const [rows] = await this.pool().execute<RowDataPacket[]>(
			'SELECT product_id FROM favorite WHERE favorite_id = ? AND user_id = ?',
			[id, userId],
		);
		if (!rows.length) throw new NotFoundException('Saved item not found.');

		await this.checkVariant(rows[0].product_id, Number(variantId));

		const [dupe] = await this.pool().execute<RowDataPacket[]>(
			'SELECT 1 FROM favorite WHERE user_id = ? AND variant_id = ? AND favorite_id <> ?',
			[userId, Number(variantId), id],
		);
		if (dupe.length) throw new BadRequestException('You already saved that one.');

		await this.pool().execute(
			'UPDATE favorite SET variant_id = ? WHERE favorite_id = ? AND user_id = ?',
			[Number(variantId), id, userId],
		);
		return { favorite_id: id, product_id: rows[0].product_id, variant_id: Number(variantId) };
	}

	async remove(userId: number, id: number) {
		const [res] = await this.pool().execute<OkPacket>(
			'DELETE FROM favorite WHERE favorite_id = ? AND user_id = ?',
			[id, userId],
		);
		return res.affectedRows > 0;
	}
}