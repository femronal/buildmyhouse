import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class BusinessReviewDto {
  @IsIn(['move_to_contractor_app', 'move_to_vendor', 'mark_business_keep_role', 'confirm_homeowner'])
  action!: 'move_to_contractor_app' | 'move_to_vendor' | 'mark_business_keep_role' | 'confirm_homeowner';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsBoolean()
  force?: boolean;
}
