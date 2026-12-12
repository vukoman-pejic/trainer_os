import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, PaymentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PackagesService {
  constructor(private readonly prisma: PrismaService) {}

  async getPackages() {
    return this.prisma.package.findMany({
      where: {
        active: true,
      },
      orderBy: {
        sessionCount: 'asc',
      },
    });
  }

  async assignPackage(clientId: string, packageId: string) {
    const client = await this.prisma.clientProfile.findUnique({
      where: {
        id: clientId,
      },
    });

    if (!client) {
      throw new NotFoundException('Client not found');
    }

    const existingPackage = await this.prisma.clientPackage.findFirst({
      where: {
        clientId,
        active: true,
      },
    });

    if (existingPackage) {
      throw new BadRequestException('Client already has an active package');
    }

    const packageEntity = await this.prisma.package.findUnique({
      where: {
        id: packageId,
      },
    });

    if (!packageEntity || !packageEntity.active) {
      throw new NotFoundException('Package not found');
    }

    return this.prisma.clientPackage.create({
      data: {
        clientId,
        packageId,
        remainingSessions: packageEntity.sessionCount,
        paymentStatus: PaymentStatus.UNPAID,
        active: true,
      },
    });
  }

  // Zamena tipa paketa na istom redu (booking-zi ostaju vezani za njega).
  // Preostali termini = ukupno u novom paketu - vec iskoristeni.
  async changePackage(clientPackageId: string, packageId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const clientPackage = await tx.clientPackage.findUnique({
          where: {
            id: clientPackageId,
          },
        });

        if (!clientPackage) {
          throw new NotFoundException('Client package not found');
        }

        const newPackage = await tx.package.findUnique({
          where: {
            id: packageId,
          },
        });

        if (!newPackage || !newPackage.active) {
          throw new NotFoundException('Package not found');
        }

        // Termini koji trose paket (otkazani se ne racunaju, oni su vraceni)
        const usedSessions = await tx.booking.count({
          where: {
            clientPackageId,
            status: {
              in: [
                BookingStatus.CONFIRMED,
                BookingStatus.RESCHEDULED,
                BookingStatus.PENDING_APPROVAL,
                BookingStatus.COMPLETED,
                BookingStatus.NO_SHOW,
              ],
            },
          },
        });

        const remainingSessions = newPackage.sessionCount - usedSessions;

        if (remainingSessions < 0) {
          throw new BadRequestException(
            `New package has ${newPackage.sessionCount} sessions, but ${usedSessions} are already used`,
          );
        }

        return tx.clientPackage.update({
          where: {
            id: clientPackageId,
          },
          data: {
            packageId,
            remainingSessions,
            active: remainingSessions > 0,
          },
          include: {
            package: true,
          },
        });
      },
      { maxWait: 10000, timeout: 15000 },
    );
  }

  async updatePayment(clientPackageId: string, paymentStatus: PaymentStatus) {
    const clientPackage = await this.prisma.clientPackage.findUnique({
      where: {
        id: clientPackageId,
      },
    });

    if (!clientPackage) {
      throw new NotFoundException('Client package not found');
    }

    return this.prisma.clientPackage.update({
      where: {
        id: clientPackageId,
      },
      data: {
        paymentStatus,
      },
    });
  }
}
