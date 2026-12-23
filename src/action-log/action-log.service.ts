import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { ActionLog, ActionType, TargetEntity } from './entities/action-log.entity';

@Injectable()
export class ActionLogService {
  constructor(
    @InjectRepository(ActionLog)
    private readonly actionLogRepository: Repository<ActionLog>,
  ) {}

  // 트랜잭션 안에서 호출할 때는 manager를 넘겨 같은 DB 연결을 사용해야 한다.
  // 넘기지 않으면 커넥션 풀에서 연결을 하나 더 기다리다 교착 상태가 될 수 있다.
  async logAction(
    userId: number,
    action: ActionType,
    targetEntity: TargetEntity,
    targetId?: number,
    details?: string,
    manager?: EntityManager,
  ) {
    const repository = manager
      ? manager.getRepository(ActionLog)
      : this.actionLogRepository;

    const log = repository.create({
      userId,
      action,
      targetEntity,
      targetId,
      details,
    });
    return await repository.save(log);
  }
}
