import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/rbac.guard';
import { Roles } from '../auth/rbac.guard';
import { PermissionsGuard } from '../hr/permissions/permissions.guard';
import { RequirePermissions } from '../hr/permissions/require-permissions.decorator';
import { SetUserVerificationDto } from './dto/set-user-verification.dto';
import { BusinessReviewDto } from './dto/business-review.dto';

@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('role') role?: string,
    @Query('status') status?: string,
  ) {
    return this.usersService.findAll({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      search,
      role,
      status,
    });
  }

  @Get('business-review')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('homeowners.view')
  businessReview() {
    return this.usersService.listBusinessReview();
  }

  @Get('homeowner-follow-up-list')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('homeowners.view')
  homeownerFollowUpList() {
    return this.usersService.homeownerFollowUpList();
  }

  @Post(':id/business-review')
  @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
  @Roles('admin')
  @RequirePermissions('homeowners.edit')
  applyBusinessReview(@Param('id') id: string, @Body() body: BusinessReviewDto, @Req() req: { user: { sub: string } }) {
    return this.usersService.applyBusinessReview(id, req.user.sub, body);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }

  @Patch(':id/verification')
  setVerification(@Param('id') id: string, @Body() body: SetUserVerificationDto) {
    return this.usersService.setVerification(id, body.verified);
  }
}
