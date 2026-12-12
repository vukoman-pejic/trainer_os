import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PaymentStatus, UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AssignPackageDto } from './dto/assign-package.dto';
import { ChangePackageDto } from './dto/change-package.dto';
import { UpdatePaymentDto } from './dto/update-payment.dto';
import { PackagesService } from './packages.service';

// VAZNO: raniji kontroler nije imao guard-ove, pa su rute bile otvorene
// svima (osim ako postoji globalni guard). Sada su samo za trenera.
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.TRAINER)
export class PackagesController {
  constructor(private readonly packagesService: PackagesService) {}

  @Get('packages')
  getPackages() {
    return this.packagesService.getPackages();
  }

  @Post('clients/:id/packages')
  assignPackage(@Param('id') clientId: string, @Body() dto: AssignPackageDto) {
    return this.packagesService.assignPackage(clientId, dto.packageId);
  }

  // Zamena tipa paketa (npr. 8 -> 12 termina)
  @Patch('client-packages/:id')
  changePackage(@Param('id') id: string, @Body() dto: ChangePackageDto) {
    return this.packagesService.changePackage(id, dto.packageId);
  }

  @Patch('client-packages/:id/payment')
  updatePayment(@Param('id') id: string, @Body() dto: UpdatePaymentDto) {
    return this.packagesService.updatePayment(
      id,
      dto.paymentStatus as PaymentStatus,
    );
  }
}
