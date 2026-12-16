import { IsBoolean } from 'class-validator';

/** Проект на паузе (16.12.2026): true — поставить, false — снять. */
export class SetPauseDto {
  @IsBoolean()
  paused: boolean;
}
