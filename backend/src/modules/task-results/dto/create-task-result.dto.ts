import { IsEnum, IsString, IsOptional, Matches, MaxLength } from 'class-validator';
import { TaskResultType } from '../task-result.entity';

export class CreateTaskResultDto {
  @IsEnum(TaskResultType)
  type: TaskResultType;

  @IsString()
  content: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  // 27.11.2026: путь файла — только файл, загруженный на сервер
  // (uuid.ext в /uploads/files).
  @IsOptional()
  @IsString()
  @Matches(/^\/uploads\/files\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/, { message: 'Некорректный путь файла' })
  filePath?: string;
}
