import { IsString } from 'class-validator';

export class ChangePackageDto {
  @IsString()
  packageId!: string;
}
