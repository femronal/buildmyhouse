import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { NextStepService } from './next-step.service';

@Controller('contractor')
export class ContractorHomeController {
  constructor(private readonly nextStep: NextStepService) {}

  @Get('home-next-steps')
  @UseGuards(JwtAuthGuard)
  async home(@Req() req: { user: { sub: string } }) {
    const result = await this.nextStep.forContractorHome(req.user.sub);
    return { jobs: result.jobs, finished: result.finished };
  }
}
