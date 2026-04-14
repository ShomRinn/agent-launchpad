import Redis from 'ioredis';
import { env } from '../../config/index.js';
import { CacheKeys } from './keys.js';
import { createChildLogger } from '../../utils/logger.js';
import type { BotStatus } from '@prisma/client';

const logger = createChildLogger('pubsub');

// Separate Redis connections for pub/sub (required by Redis)
let publisher: Redis | null = null;
let subscriber: Redis | null = null;

// Event types
export interface BotStatusEvent {
  type: 'bot_status';
  characterId: string;
  botId: string;
  status: BotStatus;
  previousStatus?: BotStatus;
  error?: string;
  timestamp: number;
}

export interface UserNotificationEvent {
  type: 'notification';
  userId: string;
  title: string;
  message: string;
  action?: {
    type: 'open_character' | 'open_profile' | 'open_url';
    payload: string;
  };
  timestamp: number;
}

export interface SystemEvent {
  type: 'system';
  event: 'maintenance_start' | 'maintenance_end' | 'config_update' | 'cache_clear';
  data?: Record<string, unknown>;
  timestamp: number;
}

export type PubSubEvent = BotStatusEvent | UserNotificationEvent | SystemEvent;

type EventHandler<T extends PubSubEvent> = (event: T) => void | Promise<void>;

class PubSubService {
  private handlers: Map<string, Set<EventHandler<PubSubEvent>>> = new Map();
  private isSubscribed = false;

  /**
   * Initialize pub/sub connections
   */
  async initialize(): Promise<void> {
    if (publisher && subscriber) {
      return;
    }

    // Create separate connections for pub/sub
    publisher = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy(times): number {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
    });

    subscriber = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      retryStrategy(times): number {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
    });

    // Set up message handler
    subscriber.on('message', (channel: string, message: string) => {
      this.handleMessage(channel, message);
    });

    publisher.on('error', (error) => {
      logger.error({ error }, 'Publisher connection error');
    });

    subscriber.on('error', (error) => {
      logger.error({ error }, 'Subscriber connection error');
    });

    logger.info('Pub/Sub service initialized');
  }

  /**
   * Close pub/sub connections
   */
  async shutdown(): Promise<void> {
    if (subscriber) {
      await subscriber.quit();
      subscriber = null;
    }
    if (publisher) {
      await publisher.quit();
      publisher = null;
    }
    this.handlers.clear();
    this.isSubscribed = false;
    logger.info('Pub/Sub service shut down');
  }

  /**
   * Subscribe to bot status updates
   */
  async subscribeToBotStatus(handler: EventHandler<BotStatusEvent>): Promise<void> {
    const channel = CacheKeys.channels.botStatus;
    await this.subscribe(channel, handler as EventHandler<PubSubEvent>);
  }

  /**
   * Subscribe to user notifications
   */
  async subscribeToUserNotifications(
    userId: string,
    handler: EventHandler<UserNotificationEvent>
  ): Promise<void> {
    const channel = CacheKeys.channels.userNotifications(userId);
    await this.subscribe(channel, handler as EventHandler<PubSubEvent>);
  }

  /**
   * Subscribe to system events
   */
  async subscribeToSystemEvents(handler: EventHandler<SystemEvent>): Promise<void> {
    const channel = CacheKeys.channels.systemEvents;
    await this.subscribe(channel, handler as EventHandler<PubSubEvent>);
  }

  /**
   * Publish bot status update
   */
  async publishBotStatus(event: Omit<BotStatusEvent, 'type' | 'timestamp'>): Promise<void> {
    const fullEvent: BotStatusEvent = {
      ...event,
      type: 'bot_status',
      timestamp: Date.now(),
    };

    await this.publish(CacheKeys.channels.botStatus, fullEvent);
  }

  /**
   * Publish user notification
   */
  async publishUserNotification(
    userId: string,
    notification: Omit<UserNotificationEvent, 'type' | 'userId' | 'timestamp'>
  ): Promise<void> {
    const fullEvent: UserNotificationEvent = {
      ...notification,
      type: 'notification',
      userId,
      timestamp: Date.now(),
    };

    await this.publish(CacheKeys.channels.userNotifications(userId), fullEvent);
  }

  /**
   * Publish system event
   */
  async publishSystemEvent(
    event: Omit<SystemEvent, 'type' | 'timestamp'>
  ): Promise<void> {
    const fullEvent: SystemEvent = {
      ...event,
      type: 'system',
      timestamp: Date.now(),
    };

    await this.publish(CacheKeys.channels.systemEvents, fullEvent);
  }

  /**
   * Unsubscribe from a channel
   */
  async unsubscribe(channel: string, handler?: EventHandler<PubSubEvent>): Promise<void> {
    if (!subscriber) return;

    if (handler) {
      const handlers = this.handlers.get(channel);
      if (handlers) {
        handlers.delete(handler);
        if (handlers.size === 0) {
          this.handlers.delete(channel);
          await subscriber.unsubscribe(channel);
        }
      }
    } else {
      this.handlers.delete(channel);
      await subscriber.unsubscribe(channel);
    }
  }

  /**
   * Internal subscribe method
   */
  private async subscribe(channel: string, handler: EventHandler<PubSubEvent>): Promise<void> {
    if (!subscriber) {
      await this.initialize();
    }

    if (!this.handlers.has(channel)) {
      this.handlers.set(channel, new Set());
      await subscriber!.subscribe(channel);
      logger.debug({ channel }, 'Subscribed to channel');
    }

    this.handlers.get(channel)!.add(handler);
  }

  /**
   * Internal publish method
   */
  private async publish(channel: string, event: PubSubEvent): Promise<void> {
    if (!publisher) {
      await this.initialize();
    }

    const message = JSON.stringify(event);
    await publisher!.publish(channel, message);
    logger.debug({ channel, type: event.type }, 'Published event');
  }

  /**
   * Handle incoming message
   */
  private handleMessage(channel: string, message: string): void {
    const handlers = this.handlers.get(channel);
    if (!handlers || handlers.size === 0) {
      return;
    }

    try {
      const event = JSON.parse(message) as PubSubEvent;

      for (const handler of handlers) {
        try {
          const result = handler(event);
          if (result instanceof Promise) {
            result.catch((error) => {
              logger.error({ error, channel }, 'Handler error');
            });
          }
        } catch (error) {
          logger.error({ error, channel }, 'Handler error');
        }
      }
    } catch (error) {
      logger.error({ error, channel, message }, 'Failed to parse message');
    }
  }
}

export const pubsub = new PubSubService();
