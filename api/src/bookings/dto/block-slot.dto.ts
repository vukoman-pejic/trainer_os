import { IsISO8601 } from 'class-validator';

export class BlockSlotDto {
  @IsISO8601()
  startAt!: string;
}
