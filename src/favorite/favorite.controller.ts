import { Controller, Get, Post, Put, Delete, Body, Param, UseGuards, Request } from '@nestjs/common';
import { FavoriteService } from './favorite.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('favorite')
export class FavoriteController {
	constructor(private favoriteService: FavoriteService) {}

	@Get()
	async getMine(@Request() req: any) {
		return this.favoriteService.getMine(req.user.userId);
	}

	@Post()
	async add(@Request() req: any, @Body() body: { product_id: number; variant_id: number }) {
		return this.favoriteService.add(req.user.userId, Number(body.product_id), Number(body.variant_id));
	}

	@Put(':id')
	async update(@Request() req: any, @Param('id') id: string, @Body() body: { variant_id: number }) {
		return this.favoriteService.changeVariant(req.user.userId, +id, Number(body.variant_id));
	}

	@Delete(':id')
	async remove(@Request() req: any, @Param('id') id: string) {
		return this.favoriteService.remove(req.user.userId, +id);
	}
}