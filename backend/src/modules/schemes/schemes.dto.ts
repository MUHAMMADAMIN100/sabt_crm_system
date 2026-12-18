import { ApiProperty } from '@nestjs/swagger';
import { IsObject, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

/** PUT /schemes/board (18.12.2026, docs/SCHEMES_SPEC.md §3.1). Форму доски
 *  ({ v: 2, nodes, links, groups }) и размер проверяет сервис — boardProblem. */
export class SaveBoardDto {
  @ApiProperty({ description: 'SavedBoard: { v: 2, nodes, links, groups } — как persist() доски' })
  @IsObject()
  board: Record<string, any>;
}

/** POST /schemes/tasks (§3.3): обычная задача CRM из схемы. */
export class CreateSchemeTaskDto {
  /** id схемы на доске (направление: 'smm', 'dev', 'namo_base'…). */
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80)
  scheme: string;

  /** С какой кнопки выдана: 'money:late', 'tasks', 'step', 'metric'… */
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(80)
  key: string;

  @ApiProperty() @IsString() @MinLength(1) @MaxLength(500)
  title: string;

  @ApiProperty() @IsUUID()
  assigneeId: string;

  /** День срока по Душанбе. Настоящая ли дата и не в прошлом ли — проверяет сервис. */
  @ApiProperty({ example: '2026-12-19' }) @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Срок — дата ГГГГ-ММ-ДД' })
  dueDate: string;
}
