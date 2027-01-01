import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@travel-emissions/contracts';
import type { Response } from 'express';

export class ApiError extends HttpException {
  constructor(
    status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>[],
  ) {
    super(message, status);
  }
}

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'INVALID_INPUT',
  401: 'UNAUTHORIZED',
  404: 'NOT_FOUND',
  409: 'STATE_CONFLICT',
  429: 'RATE_LIMITED',
};

// Every error leaves the API as { code, message, details? }, never a framework default body.
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    let status = 500;
    let body: ApiErrorBody = {
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    };
    if (exception instanceof ApiError) {
      status = exception.getStatus();
      body = {
        code: exception.code,
        message: exception.message,
        details: exception.details,
      };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = {
        code: CODE_BY_STATUS[status] ?? 'INTERNAL_ERROR',
        message: exception.message,
      };
    }
    const res = host.switchToHttp().getResponse<Response>();
    res.locals.errorCode = body.code;
    res.status(status).json(body);
  }
}
