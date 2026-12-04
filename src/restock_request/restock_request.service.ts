import { Injectable, BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RowDataPacket, OkPacket } from 'mysql2';

const SELECT_RR = `
  SELECT r.*, p.product_name, s.size_name, c.color_name,
         pv.variant_location, pv.variant_stock_quantity,
         CONCAT(e.employee_first_name, ' ', e.employee_last_name) AS employee_name,
         e.employee_position
  FROM restock_request r
  LEFT JOIN product_variant pv ON pv.variant_id = r.variant_id
  LEFT JOIN product p ON p.product_id = pv.product_id
  LEFT JOIN sizes s ON s.size_id = pv.size_id
  LEFT JOIN color c ON c.color_id = pv.color_id
  LEFT JOIN employee e ON e.employee_id = r.employee_id`;

@Injectable()
export class RestockRequestService {
  constructor(private db: DatabaseService) {}
  private pool = () => this.db.getPool();

  async create(userId: number, body: { variant_id?: number; quantity_requested?: number; note?: string }) {
    const variantId = Number(body.variant_id);
    const qty = Number(body.quantity_requested);
    if (!variantId) throw new BadRequestException('variant_id is required.');
    if (!Number.isInteger(qty) || qty <= 0) throw new BadRequestException('Quantity must be a whole number above 0.');

    // who is sending? taken from the token, never from the body
    const [emp] = await this.pool().execute<RowDataPacket[]>(
      'SELECT employee_id FROM employee WHERE user_id = ?', [userId]);
    if (!emp.length) throw new ForbiddenException('Your account is not linked to an employee record.');

    const [pv] = await this.pool().execute<RowDataPacket[]>(
      'SELECT variant_id FROM product_variant WHERE variant_id = ?', [variantId]);
    if (!pv.length) throw new NotFoundException('Variant not found.');

    const note = (body.note ?? '').trim().slice(0, 255) || null;
    const [res] = await this.pool().execute<OkPacket>(
      `INSERT INTO restock_request (employee_id, variant_id, quantity_requested, note)
       VALUES (?, ?, ?, ?)`, [emp[0].employee_id, variantId, qty, note]);
    return this.findById(res.insertId);
  }

  async findById(id: number) {
    const [rows] = await this.pool().execute<RowDataPacket[]>(`${SELECT_RR} WHERE r.request_id = ?`, [id]);
    return rows[0];
  }

  async getMine(userId: number) {
    const [rows] = await this.pool().execute<RowDataPacket[]>(
      `${SELECT_RR} WHERE e.user_id = ? ORDER BY r.created_at DESC`, [userId]);
    return rows;
  }

  async getAll() {
    const [rows] = await this.pool().execute<RowDataPacket[]>(`${SELECT_RR} ORDER BY r.created_at DESC`);
    return rows;
  }

  // manager: Pending -> Approved/Declined, Approved -> Ordered, Declined/Ordered -> Pending (reopen)
  async decide(id: number, body: { status?: string; manager_note?: string }) {
    const cur = await this.findById(id);
    if (!cur) throw new NotFoundException('Request not found.');

    const next = body.status;
    const allowed: Record<string, string[]> = {
      Pending: ['Approved', 'Declined'],
      Approved: ['Ordered'],
      Declined: ['Pending'],
      Ordered: ['Pending'],
    };
    if (!next || !(allowed[cur.status] ?? []).includes(next)) {
      throw new BadRequestException(`Cannot change a ${cur.status} request to ${next ?? '(nothing)'}.`);
    }

    // reopening an Ordered request is only OK if its purchase order no longer exists
    if (cur.status === 'Ordered' && next === 'Pending') {
      const [po] = await this.pool().execute<RowDataPacket[]>(
        `SELECT 1 FROM product_purchase
         WHERE variant_id = ?
           AND created_at >= (SELECT created_at FROM restock_request WHERE request_id = ?)
         LIMIT 1`, [cur.variant_id, id]);
      if (po.length) {
        throw new BadRequestException(
          'This request still has a purchase order. Delete that order first, then reopen.');
      }
    }

    const mNote = (body.manager_note ?? '').trim().slice(0, 255) || cur.manager_note || null;
    await this.pool().execute(
      'UPDATE restock_request SET status = ?, manager_note = ? WHERE request_id = ?', [next, mNote, id]);
    return this.findById(id);
  }
}