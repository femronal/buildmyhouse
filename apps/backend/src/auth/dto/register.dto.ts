import { IsEmail, IsString, MinLength, IsOptional, IsIn, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class RegisterDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  password: string;

  @IsString()
  fullName: string;

  @IsString()
  @Transform(({ value }) => String(value || '').trim().toLowerCase())
  @IsIn(['homeowner', 'general_contractor', 'subcontractor', 'vendor'])
  role: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  claimToken?: string;

  @IsOptional()
  @IsIn(['professional', 'artisan', 'vendor'])
  claimKind?: 'professional' | 'artisan' | 'vendor';

  @IsOptional()
  @IsIn(['homeowner_web', 'gc_web'])
  signupApp?: string;
}



