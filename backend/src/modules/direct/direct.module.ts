import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DirectAttachment, DirectConversation, DirectConversationLabel, DirectLabel, DirectMessage, DirectReminder, DirectReply,
  DirectSetting, DirectTemplate,
} from './direct.entity';
import { DirectAiHandover, DirectAiSession } from './ai/direct-ai.entity';
import { DirectAiService } from './ai/direct-ai.service';
import { DirectAiDistribution } from './ai/direct-ai.distribution';
import { DirectSync } from './direct-sync.service';
import { DirectAiController } from './ai/direct-ai.controller';
import { User } from '../users/user.entity';
import { DirectService } from './direct.service';
import { DirectToolsService } from './direct-tools.service';
import { DirectController } from './direct.controller';
import { DirectWebhookController } from './direct-webhook.controller';
import { DirectFiles } from './direct-files';
import { AudioConverter } from './audio-converter';
import { InstagramApi } from './instagram.api';
import { NotificationsModule } from '../notifications/notifications.module';
import { GatewayModule } from '../gateway/gateway.module';
import { ClientsModule } from '../clients/clients.module';

/** «Директ» — переписка Instagram аккаунта агентства в CRM (04.11.2026). */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      DirectConversation, DirectMessage, DirectAttachment, DirectReply, DirectSetting, User,
      DirectLabel, DirectConversationLabel, DirectTemplate, DirectReminder,
      DirectAiSession, DirectAiHandover,
    ]),
    NotificationsModule,
    GatewayModule,
    ClientsModule,
  ],
  controllers: [DirectController, DirectWebhookController, DirectAiController],
  providers: [DirectService, DirectToolsService, DirectFiles, AudioConverter, InstagramApi, DirectAiService, DirectAiDistribution, DirectSync],
})
export class DirectModule {}
