import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import { ApprovalService } from './approval.service.js';
import {
  actorName,
  InternalAccessGuard,
  type ActorRequest,
} from './internal-access.guard.js';

const uuid = (id: string) => {
  if (!z.uuid().safeParse(id).success)
    throw new ApiError(400, 'INVALID_INPUT', 'id must be a uuid');
  return id;
};
const Decision = z.strictObject({
  reviewer: z.string().min(1).optional(),
  decision: z.enum(['approve', 'reject', 'request_changes']),
  notes: z.string().optional(),
  extraction_run_id: z.uuid(),
  approver_type: z.enum(['human', 'ai']).optional(),
  checks: z.array(z.string().min(1)).optional(),
});
const Publish = z.strictObject({ ci_status: z.enum(['passed', 'failed']) });
const STATUSES = ['draft', 'review', 'approved', 'deprecated', 'withdrawn'];

@Controller('internal/releases')
@UseGuards(InternalAccessGuard)
export class ReleasesController {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
  ) {}

  @Get()
  list(@Query('status') status?: string) {
    if (status !== undefined && !STATUSES.includes(status))
      throw new ApiError(
        400,
        'INVALID_INPUT',
        `status must be one of ${STATUSES.join(', ')}`,
      );
    return this.approvals.list(status);
  }

  @Post(':id/submit-review')
  @HttpCode(200)
  submit(@Param('id') id: string, @Req() req: ActorRequest) {
    return this.approvals.submitForReview(uuid(id), actorName(req.actor));
  }

  // For an admin session the reviewer is the signed-in admin and the body's `reviewer` is ignored.
  @Post(':id/decisions')
  @HttpCode(200)
  decide(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(Decision)) b: z.infer<typeof Decision>,
    @Req() req: ActorRequest,
  ) {
    const admin = req.actor.kind === 'admin';
    const reviewer = admin ? actorName(req.actor) : b.reviewer;
    if (!reviewer)
      throw new ApiError(400, 'INVALID_INPUT', 'reviewer is required');
    return this.approvals.recordDecision(
      uuid(id),
      reviewer,
      b.decision,
      b.notes,
      b.extraction_run_id,
      admin ? 'human' : (b.approver_type ?? 'human'),
      b.checks ?? (admin ? ['evidence reviewed'] : []),
      actorName(req.actor) === 'service' ? reviewer : actorName(req.actor),
    );
  }

  // Records the approved state only after confirming a standing approval and a passing CI result.
  // It does not touch the registry files: the PR/CI gate stays the way releases are published.
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(Publish)) b: z.infer<typeof Publish>,
    @Req() req: ActorRequest,
  ) {
    return this.approvals.publish(
      uuid(id),
      b.ci_status === 'passed',
      actorName(req.actor),
    );
  }
}
