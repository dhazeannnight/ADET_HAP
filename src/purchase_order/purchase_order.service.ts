import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RowDataPacket, OkPacket } from 'mysql2';

// returns the DB columns plus the names the frontend reads (status, order_date, quantity, variant_id, product_id)
const SELECT_PO = `
	SELECT po.*,
		po.purchase_order_status AS status,
		po.purchase_order_date AS order_date,
		pp.variant_id AS variant_id,
		pp.product_purchase_quantity_ordered AS quantity,
		pv.product_id AS product_id
	FROM purchase_order po
	LEFT JOIN product_purchase pp ON pp.product_purchase_id = (
		SELECT MIN(product_purchase_id) FROM product_purchase WHERE purchase_order_id = po.purchase_order_id)
	LEFT JOIN product_variant pv ON pv.variant_id = pp.variant_id`;

@Injectable()
export class PurchaseOrderService {
	constructor(private db: DatabaseService) {}

	private pool = () => this.db.getPool();

	// accepts both DB names and the names the frontend sends
	private normalize(b: any) {
		const qty = b.quantity !== undefined && b.quantity !== '' && b.quantity !== null ? Number(b.quantity) : undefined;
		return {
			supplier_id: b.supplier_id ? Number(b.supplier_id) : undefined,
			employee_id: b.employee_id ? Number(b.employee_id) : undefined,
			order_date: b.purchase_order_date ?? b.order_date,
			expected_date: b.purchase_expected_date ?? b.expected_date,
			received_date: b.purchase_order_received_date ?? b.received_date,
			status: b.purchase_order_status ?? b.status ?? b.order_status ?? b.po_status,
			variant_id: b.variant_id ? Number(b.variant_id) : undefined,
			quantity: qty !== undefined && !Number.isNaN(qty) ? qty : undefined,
		};
	}

	async createPurchaseOrder(body: any) {
		const n = this.normalize(body);

		if (!n.employee_id) {
			throw new ForbiddenException('Employee ID missing from request.');
		}
		if (!n.supplier_id) {
			throw new BadRequestException('supplier_id is required.');
		}

		const [userRows] = await this.pool().execute<RowDataPacket[]>(
			`SELECT u.role FROM employee e JOIN users u ON e.user_id = u.id WHERE e.employee_id = ?`,
			[n.employee_id]);
		if (!userRows.length || userRows[0].role === 'user') {
			throw new ForbiddenException(
				'Unauthorized: Purchase order creation requires manager or admin privileges.');
		}

		const status = n.status || 'Pending';
		const orderDate = n.order_date || new Date().toISOString().slice(0, 10);
		const expected = n.expected_date || orderDate;

		const [result] = await this.pool().execute<OkPacket>(
			`INSERT INTO purchase_order (supplier_id, employee_id, purchase_order_date, purchase_expected_date,
			 purchase_order_received_date, purchase_order_status) VALUES (?, ?, ?, ?, ?, ?)`,
			[n.supplier_id, n.employee_id, orderDate, expected, n.received_date || null, status],
		);

		// remember which variant + quantity this order is for
		if (n.variant_id && n.quantity && n.quantity > 0) {
			await this.pool().execute(
				`INSERT INTO product_purchase (purchase_order_id, variant_id, product_purchase_quantity_ordered,
				 product_purchase_status) VALUES (?, ?, ?, ?)`,
				[result.insertId, n.variant_id, n.quantity, status],
			);
		}
		return this.findById(result.insertId);
	}

	async findById(id: number) {
		const [rows] = await this.pool().execute<RowDataPacket[]>(
			`${SELECT_PO} WHERE po.purchase_order_id = ?`, [id]);
		return rows[0];
	}

	async getAll() {
		const [rows] = await this.pool().execute<RowDataPacket[]>(SELECT_PO);
		return rows;
	}

	async updatePurchaseOrder(id: number, body: any) {
		const n = this.normalize(body);

		const fields: string[] = [];
		const values: any[] = [];
		if (n.supplier_id) { fields.push('supplier_id = ?'); values.push(n.supplier_id); }
		if (n.employee_id) { fields.push('employee_id = ?'); values.push(n.employee_id); }
		if (n.order_date) { fields.push('purchase_order_date = ?'); values.push(n.order_date); }
		if (n.expected_date) { fields.push('purchase_expected_date = ?'); values.push(n.expected_date); }
		if (n.received_date !== undefined) { fields.push('purchase_order_received_date = ?'); values.push(n.received_date || null); }
		if (n.status) { fields.push('purchase_order_status = ?'); values.push(n.status); }

		if (fields.length) {
			values.push(id);
			const [res] = await this.pool().execute<OkPacket>(
				`UPDATE purchase_order SET ${fields.join(', ')} WHERE purchase_order_id = ?`, values);
			if (res.affectedRows === 0 && !(await this.findById(id))) {
				throw new NotFoundException('Purchase order not found');
			}
		}

		// keep the variant / quantity / status on the order's line
		const [lines] = await this.pool().execute<RowDataPacket[]>(
			`SELECT product_purchase_id FROM product_purchase
			 WHERE purchase_order_id = ? ORDER BY product_purchase_id LIMIT 1`, [id]);

		if (lines.length) {
			const lf: string[] = [];
			const lv: any[] = [];
			if (n.variant_id) { lf.push('variant_id = ?'); lv.push(n.variant_id); }
			if (n.quantity && n.quantity > 0) { lf.push('product_purchase_quantity_ordered = ?'); lv.push(n.quantity); }
			if (n.status) { lf.push('product_purchase_status = ?'); lv.push(n.status); }
			if (lf.length) {
				lv.push(lines[0].product_purchase_id);
				await this.pool().execute(
					`UPDATE product_purchase SET ${lf.join(', ')} WHERE product_purchase_id = ?`, lv);
			}
		} else if (n.variant_id && n.quantity && n.quantity > 0) {
			const po = await this.findById(id);
			await this.pool().execute(
				`INSERT INTO product_purchase (purchase_order_id, variant_id, product_purchase_quantity_ordered,
				 product_purchase_status) VALUES (?, ?, ?, ?)`,
				[id, n.variant_id, n.quantity, n.status ?? po?.purchase_order_status ?? 'Pending'],
			);
		}

		return this.findById(id);
	}

	async deletePurchaseOrder(id: number) {
		// remember what this order was for, before the lines are removed
		const [lines] = await this.pool().execute<RowDataPacket[]>(
			`SELECT pp.variant_id,
			        DATE_FORMAT(pp.created_at, '%Y-%m-%d %H:%i:%s') AS line_created,
			        po.purchase_order_received_date AS received,
			        LOWER(po.purchase_order_status) AS status
			 FROM product_purchase pp
			 JOIN purchase_order po ON po.purchase_order_id = pp.purchase_order_id
			 WHERE pp.purchase_order_id = ?`, [id]);

		// lines reference the order, so remove them first
		await this.pool().execute('DELETE FROM product_purchase WHERE purchase_order_id = ?', [id]);
		const [res] = await this.pool().execute<OkPacket>(
			'DELETE FROM purchase_order WHERE purchase_order_id = ?', [id]);
		const deleted = res.affectedRows > 0;

		// an order that never arrived is gone, so its staff request goes back to Approved
		if (deleted) {
			for (const l of lines) {
				const arrived = l.received || ['received', 'completed', 'delivered'].includes(l.status);
				if (!l.variant_id || arrived) continue;
				await this.pool().execute(
					`UPDATE restock_request SET status = 'Approved'
					 WHERE request_id = (
					   SELECT request_id FROM (
					     SELECT request_id FROM restock_request
					     WHERE variant_id = ? AND status = 'Ordered' AND created_at <= ?
					     ORDER BY created_at DESC LIMIT 1
					   ) t)`, [l.variant_id, l.line_created]);
			}
		}
		return deleted;
	}
}