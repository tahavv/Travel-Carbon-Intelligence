import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from '../common/errors.js';
import { ZodValidationPipe } from '../common/validation.js';
import { ApprovalService } from './approval.service.js';
import { InternalAuthGuard } from './internal-auth.guard.js';

const uuid = (id: string) => {
  if (!z.uuid().safeParse(id).success)
    throw new ApiError(400, 'INVALID_INPUT', 'id must be a uuid');
  return id;
};
const Decision = z.strictObject({
  reviewer: z.string().min(1),
  decision: z.enum(['approve', 'reject', 'request_changes']),
  notes: z.string().optional(),
  extraction_run_id: z.uuid(),
});
const Publish = z.strictObject({ ci_status: z.enum(['passed', 'failed']) });

@Controller('internal/releases')
@UseGuards(InternalAuthGuard)
export class ReleasesController {
  constructor(
    @Inject(ApprovalService) private readonly approvals: ApprovalService,
  ) {}

  @Post(':id/submit-review')
  @HttpCode(200)
  submit(@Param('id') id: string) {
    return this.approvals.submitForReview(uuid(id));
  }

  @Post(':id/decisions')
  @HttpCode(200)
  decide(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(Decision)) b: z.infer<typeof Decision>,
  ) {
    return this.approvals.recordDecision(
      uuid(id),
      b.reviewer,
      b.decision,
      b.notes,
      b.extraction_run_id,
    );
  }

  // Records the approved state only after confirming a standing approval and a passing CI result.
  // It does not touch the registry files: the PR/CI gate stays the way releases are published.
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(Publish)) b: z.infer<typeof Publish>,
  ) {
    return this.approvals.publish(uuid(id), b.ci_status === 'passed');
  }
}
