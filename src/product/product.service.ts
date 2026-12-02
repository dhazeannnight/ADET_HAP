import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RowDataPacket, OkPacket } from 'mysql2';

@Injectable()
export class ProductService {
	constructor(private db: DatabaseService) { }

	private pool = () => this.db.getPool();

	async createProduct(category_id: number,
		product_name: string,
		product_brand: string | null,
		product_price: number | null,
		product_type: string,
		product_gender: string,
		product_age_group: string,
		product_status: string,
		product_image: string | null = null) {

		const [result] = await this.pool().execute<OkPacket>(
			`INSERT INTO product (category_id, product_name, product_brand, product_price, product_type, product_gender, 
			product_age_group, product_status, product_image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			[category_id, product_name, product_brand ?? null, product_price ?? null, product_type,
				product_gender, product_age_group, product_status, product_image ?? null],
		);
		return {
			id: result.insertId, category_id, product_name, product_brand: product_brand ?? null,
			product_price: product_price ?? null, product_type, product_gender, product_age_group, product_status
		};
	}

	async findById(id: number) {
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			'SELECT * FROM product WHERE product_id = ?',
			[id],
		);
		return rows[0];
	}

	async getAll() {
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			'SELECT * FROM product',
		);
		return rows;
	}

	async updateProduct(id: number, partial: {
		category_id?: number; product_name?: string; product_brand?: string | null;
		product_price?: number | null; product_type?: string; product_gender?: string;
		product_age_group?: string; product_status?: string; product_image?: string | null;
	}) {
		const fields: string[] = [];
		const values: any[] = [];

		if (partial.product_image !== undefined) {
			fields.push('product_image = ?');
			values.push(partial.product_image || null);
		}

		if (partial.category_id !== undefined) {
			fields.push('category_id = ?');
			values.push(partial.category_id);
		}

		if (partial.product_name !== undefined) {
			fields.push('product_name = ?');
			values.push(partial.product_name);
		}

		if (partial.product_brand !== undefined) {
			fields.push('product_brand = ?');
			values.push(partial.product_brand || null);
		}

		if (partial.product_price !== undefined) {
			fields.push('product_price = ?');
			values.push(partial.product_price ?? null);
		}

		if (partial.product_type !== undefined) {
			fields.push('product_type = ?');
			values.push(partial.product_type);
		}

		if (partial.product_gender !== undefined) {
			fields.push('product_gender = ?');
			values.push(partial.product_gender);
		}

		if (partial.product_age_group !== undefined) {
			fields.push('product_age_group = ?');
			values.push(partial.product_age_group);
		}

		if (partial.product_status !== undefined) {
			fields.push('product_status = ?');
			values.push(partial.product_status);
		}

		if (fields.length === 0) return await this.findById(id);
		values.push(id);
		const sql = `UPDATE product SET ${fields.join(', ')} WHERE product_id = ?`;
		await this.pool().execute(sql, values);
		return this.findById(id);
	}

	async deleteProduct(id: number) {
		const conn = await this.pool().getConnection();
		try {
			await conn.beginTransaction();
			await conn.execute(
				`UPDATE product_purchase SET variant_id = NULL
			 WHERE variant_id IN (SELECT variant_id FROM product_variant WHERE product_id = ?)`, [id]);
			await conn.execute('DELETE FROM product_variant WHERE product_id = ?', [id]);
			const [res] = await conn.execute<OkPacket>('DELETE FROM product WHERE product_id = ?', [id]);
			await conn.commit();
			return res.affectedRows > 0;
		} catch (e) {
			await conn.rollback();
			throw e;
		} finally {
			conn.release();
		}
	}
}