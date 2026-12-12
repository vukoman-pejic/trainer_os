import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ActorType,
  BookingStatus,
  Prisma,
  PaymentStatus,
  NotificationType,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DateTime } from 'luxon';

const APP_TIME_ZONE = 'Europe/Belgrade';

// Polja korisnika koja smeju da se salju na front (bez passwordHash)
const safeUserSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  role: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class ClientService {
  private readonly logger = new Logger(ClientService.name);

  constructor(private readonly prisma: PrismaService) {}

  private readonly slots = [
    '07:00',
    '08:00',
    '09:00',
    '10:00',
    '11:00',
    '16:00',
    '17:00',
    '18:00',
    '19:00',
    '20:00',
    '21:00',
  ];

  private createBelgradeDate(date: string, time: string) {
    return DateTime.fromISO(`${date}T${time}`, {
      zone: APP_TIME_ZONE,
    })
      .toUTC()
      .toJSDate();
  }

  private toBelgradeDateTime(date: Date) {
    return DateTime.fromJSDate(date, {
      zone: 'utc',
    }).setZone(APP_TIME_ZONE);
  }

  private formatBelgradeDateTime(date: Date) {
    return DateTime.fromJSDate(date, {
      zone: 'utc',
    })
      .setZone(APP_TIME_ZONE)
      .toFormat('dd.MM.yyyy. HH:mm');
  }

  private getSlotCapacity(date: Date) {
    const belgradeDate = this.toBelgradeDateTime(date);

    const day = belgradeDate.weekday % 7;
    const hour = belgradeDate.hour;

    const isSaturday = day === 6;

    // Individualni termini: svaki dan 07:00, radnim danima 09:00 i 11:00,
    // subotom 09:00
    const isIndividualSlot =
      hour === 7 || (isSaturday ? hour === 9 : hour === 9 || hour === 11);

    return isIndividualSlot ? 1 : 5;
  }

  private validateSlot(startAt: Date) {
    const belgradeDate = this.toBelgradeDateTime(startAt);

    const day = belgradeDate.weekday % 7;

    if (day === 0) {
      throw new BadRequestException('Studio is closed on Sundays');
    }

    const hour = belgradeDate.hour;
    const minutes = belgradeDate.minute;

    // Petkom nema termina u 21h
    const weekdayHours =
      day === 5
        ? [7, 8, 9, 10, 11, 16, 17, 18, 19, 20]
        : [7, 8, 9, 10, 11, 16, 17, 18, 19, 20, 21];

    const saturdayHours = [7, 8, 9, 10, 11];

    const allowedHours = day === 6 ? saturdayHours : weekdayHours;

    if (minutes !== 0 || !allowedHours.includes(hour)) {
      throw new BadRequestException('Invalid training slot');
    }
  }

  private getAvailabilityRange() {
    const now = DateTime.now().setZone(APP_TIME_ZONE);

    const rangeStart = now.startOf('day');

    const rangeEnd = now.plus({ days: 60 }).endOf('day');

    const minBookAt = now.plus({ hours: 24 });

    return {
      rangeStart: rangeStart.toUTC().toJSDate(),
      rangeEnd: rangeEnd.toUTC().toJSDate(),
      minBookAt: minBookAt.toUTC().toJSDate(),
      rangeStartBelgrade: rangeStart,
    };
  }

  private isInsideRange(date: Date, start: Date, end: Date) {
    return date >= start && date <= end;
  }

  async getDashboard(userId: string) {
    const now = new Date();

    const profile = await this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
      include: {
        user: { select: safeUserSelect },
        trainer: { select: safeUserSelect },
        clientPackages: {
          where: {
            active: true,
          },
          include: {
            package: true,
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundException('Client not found');
    }

    const nextSession = await this.prisma.booking.findFirst({
      where: {
        clientId: profile.id,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
        endAt: {
          gt: now,
        },
      },
      include: {
        workoutTemplate: true,
      },
      orderBy: {
        startAt: 'asc',
      },
    });

    const recentPastSessions = await this.prisma.booking.findMany({
      where: {
        clientId: profile.id,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
        endAt: {
          lt: now,
        },
      },
      include: {
        workoutTemplate: true,
      },
      orderBy: {
        startAt: 'desc',
      },
      take: 3,
    });

    return {
      profile,
      activePackage: profile.clientPackages[0] || null,
      nextSession,
      recentPastSessions,
    };
  }

  async getSessions(userId: string) {
    const now = new Date();

    const profile = await this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
    });

    if (!profile) {
      throw new NotFoundException('Client not found');
    }

    const upcomingSessions = await this.prisma.booking.findMany({
      where: {
        clientId: profile.id,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
        endAt: {
          gt: now,
        },
      },
      include: {
        workoutTemplate: true,
        workoutLog: {
          include: {
            exercises: true,
          },
        },
      },
      orderBy: {
        startAt: 'asc',
      },
    });

    const pastSessions = await this.prisma.booking.findMany({
      where: {
        clientId: profile.id,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
        endAt: {
          lt: now,
        },
      },
      include: {
        workoutTemplate: true,
        workoutLog: {
          include: {
            exercises: true,
          },
        },
      },
      orderBy: {
        startAt: 'desc',
      },
    });

    return {
      upcomingSessions,
      pastSessions,
    };
  }

  async getProfile(userId: string) {
    return this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
      include: {
        user: { select: safeUserSelect },
        trainer: { select: safeUserSelect },
      },
    });
  }

  async updateProfile(
    userId: string,
    data: {
      phone?: string;
      goals?: string;
      injuries?: string;
    },
  ) {
    const profile = await this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
    });

    if (!profile) {
      throw new NotFoundException('Client not found');
    }

    await this.prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        phone: data.phone,
      },
    });

    return this.prisma.clientProfile.update({
      where: {
        id: profile.id,
      },
      data: {
        goals: data.goals,
        injuries: data.injuries,
      },
      include: {
        user: { select: safeUserSelect },
        trainer: { select: safeUserSelect },
      },
    });
  }

  async getAvailability(userId: string) {
    const profile = await this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
    });

    if (!profile) {
      throw new NotFoundException('Client not found');
    }

    const { rangeStart, rangeEnd, minBookAt, rangeStartBelgrade } =
      this.getAvailabilityRange();

    const bookings = await this.prisma.booking.findMany({
      where: {
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
        startAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      select: {
        id: true,
        clientId: true,
        startAt: true,
      },
    });

    // Blokirani termini (trener ih je oznacio kao zauzete)
    const blockedSlots = await this.prisma.blockedSlot.findMany({
      where: {
        startAt: { gte: rangeStart, lte: rangeEnd },
      },
      select: { startAt: true },
    });

    const blockedSet = new Set(blockedSlots.map((b) => b.startAt.getTime()));

    const days = Array.from({ length: 60 }, (_, dayIndex) => {
      const dayDateTime = rangeStartBelgrade.plus({ days: dayIndex });
      const dayDate = dayDateTime.toFormat('yyyy-MM-dd');
      const isFriday = dayDateTime.weekday === 5;

      return {
        date: dayDate,
        // Petkom nema termina u 21h
        slots: this.slots
          .filter((slot) => !(isFriday && slot === '21:00'))
          .map((slot) => {
            const startAt = this.createBelgradeDate(dayDate, slot);

            const capacity = this.getSlotCapacity(startAt);

            const slotBookings = bookings.filter(
              (booking) => booking.startAt.getTime() === startAt.getTime(),
            );

            const bookedCount = slotBookings.length;

            const clientBooking = slotBookings.find(
              (booking) => booking.clientId === profile.id,
            );

            const bookedByClient = !!clientBooking;

            const isBlocked = blockedSet.has(startAt.getTime());

            return {
              startAt,
              time: slot,
              capacity,
              bookedCount,
              availableCount: isBlocked ? 0 : capacity - bookedCount,
              isFull: isBlocked || bookedCount >= capacity,
              isBlocked,
              bookedByClient,
              clientBookingId: clientBooking?.id || null,
              isBookable: startAt >= minBookAt,
            };
          }),
      };
    });

    const clientBookingsThisWeek = bookings.filter(
      (booking) =>
        booking.clientId === profile.id &&
        booking.startAt >= rangeStart &&
        booking.startAt <= rangeEnd,
    ).length;

    return {
      weekStart: rangeStart,
      weekEnd: rangeEnd,
      maxBookingsPerWeek: 3,
      clientBookingsThisWeek,
      days,
    };
  }

  async bookSession(userId: string, startAtIso: string) {
    const startAt = new Date(startAtIso);
    const endAt = new Date(startAt);
    endAt.setHours(endAt.getHours() + 1);

    this.validateSlot(startAt);

    const minBookAt = DateTime.now()
      .setZone(APP_TIME_ZONE)
      .plus({ hours: 24 })
      .toUTC()
      .toJSDate();

    if (startAt < minBookAt) {
      throw new BadRequestException(
        'You can only book sessions at least 24 hours in advance',
      );
    }

    const bookingWeekStart = DateTime.fromJSDate(startAt, { zone: 'utc' })
      .setZone(APP_TIME_ZONE)
      .startOf('week')
      .startOf('day')
      .toUTC()
      .toJSDate();

    const bookingWeekEnd = DateTime.fromJSDate(startAt, { zone: 'utc' })
      .setZone(APP_TIME_ZONE)
      .endOf('week')
      .endOf('day')
      .toUTC()
      .toJSDate();

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const profile = await tx.clientProfile.findUnique({
            where: {
              userId,
            },
            include: {
              user: true,
            },
          });

          if (!profile) {
            throw new NotFoundException('Client not found');
          }

          const activePackage = await tx.clientPackage.findFirst({
            where: {
              clientId: profile.id,
              active: true,
            },
            include: {
              package: true,
            },
          });

          if (!activePackage) {
            throw new BadRequestException('No active package');
          }

          if (
            this.isIndividualOnlySlot(startAt) &&
            !this.isIndividualPackage(activePackage.package.name)
          ) {
            throw new BadRequestException(
              'This slot is available only for individual packages',
            );
          }

          if (activePackage.remainingSessions <= 0) {
            throw new BadRequestException('No remaining sessions');
          }

          const clientBookingsThisWeek = await tx.booking.count({
            where: {
              clientId: profile.id,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
              startAt: {
                gte: bookingWeekStart,
                lte: bookingWeekEnd,
              },
            },
          });

          if (clientBookingsThisWeek >= 3) {
            throw new BadRequestException(
              'Maximum 3 bookings per week allowed',
            );
          }

          const existingClientSlot = await tx.booking.findFirst({
            where: {
              clientId: profile.id,
              startAt,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
            },
          });

          if (existingClientSlot) {
            throw new BadRequestException('You already booked this slot');
          }

          const blockedSlot = await tx.blockedSlot.findUnique({
            where: { startAt },
          });

          if (blockedSlot) {
            throw new BadRequestException('Selected slot is full');
          }

          const capacity = this.getSlotCapacity(startAt);

          const bookingsCount = await tx.booking.count({
            where: {
              startAt,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
            },
          });

          if (bookingsCount >= capacity) {
            throw new BadRequestException('Selected slot is full');
          }

          const booking = await tx.booking.create({
            data: {
              clientId: profile.id,
              clientPackageId: activePackage.id,
              startAt,
              endAt,
              status: BookingStatus.CONFIRMED,
              createdBy: ActorType.CLIENT,
            },
          });

          await this.notifyTrainer(
            tx,
            profile.trainerId,
            NotificationType.CLIENT_BOOKED,
            'New Session Booked',
            `${profile.user.firstName} ${profile.user.lastName} booked a session at ${this.formatBelgradeDateTime(startAt)}`,
          );

          await tx.clientPackage.update({
            where: {
              id: activePackage.id,
            },
            data: {
              remainingSessions: activePackage.remainingSessions - 1,
              active: activePackage.remainingSessions - 1 > 0,
            },
          });

          return booking;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error: any) {
      if (error.code === 'P2034') {
        throw new BadRequestException(
          'This slot was just booked. Please choose another one.',
        );
      }

      throw error;
    }
  }

  async cancelBooking(userId: string, bookingId: string) {
    const profile = await this.prisma.clientProfile.findUnique({
      where: {
        userId,
      },
    });

    if (!profile) {
      throw new NotFoundException('Client not found');
    }

    const booking = await this.prisma.booking.findFirst({
      where: {
        id: bookingId,
        clientId: profile.id,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
      },
      include: {
        clientPackage: true,
        client: {
          include: {
            user: true,
            trainer: true,
          },
        },
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const now = new Date();

    const diffMs = booking.startAt.getTime() - now.getTime();

    const diffHours = diffMs / (1000 * 60 * 60);

    if (diffHours < 24) {
      throw new BadRequestException(
        'Bookings can only be cancelled at least 24 hours before the session',
      );
    }

    // Transakcija vraca samo flag: da li je termin bio pun pre otkazivanja
    const wasFullBeforeCancel = await this.prisma.$transaction(
      async (tx) => {
        const slotCapacityBeforeCancel = this.getSlotCapacity(booking.startAt);

        const activeBookingsBeforeCancel = await tx.booking.count({
          where: {
            startAt: booking.startAt,
            status: {
              in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
            },
          },
        });

        // Zastita od dvostrukog otkazivanja: samo jedan zahtev moze da promeni status
        const cancelled = await tx.booking.updateMany({
          where: {
            id: booking.id,
            status: {
              in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
            },
          },
          data: {
            status: BookingStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledBy: ActorType.CLIENT,
          },
        });

        if (cancelled.count !== 1) {
          throw new BadRequestException('Booking is already cancelled');
        }

        // Atomicno povecanje: ne koristi vrednost procitanu pre transakcije
        await tx.clientPackage.update({
          where: {
            id: booking.clientPackage.id,
          },
          data: {
            remainingSessions: { increment: 1 },
            active: true,
          },
        });

        await this.notifyTrainer(
          tx,
          booking.client.trainerId,
          NotificationType.CLIENT_CANCELLED,
          'Session Cancelled',
          `${booking.client.user.firstName} ${booking.client.user.lastName} cancelled a session on ${this.formatBelgradeDateTime(booking.startAt)}`,
        );

        return activeBookingsBeforeCancel >= slotCapacityBeforeCancel;
      },
      { maxWait: 10000, timeout: 15000 },
    );

    // Posle commit-a: greska u notifikaciji ne sme da obori uspesan cancel
    if (wasFullBeforeCancel) {
      try {
        await this.notifyAvailableSlot(booking.startAt, profile.id);
      } catch (e) {
        this.logger.error('notifyAvailableSlot failed', e as any);
      }
    }

    return {
      success: true,
    };
  }

  async rescheduleBooking(
    userId: string,
    bookingId: string,
    newStartAtIso: string,
  ) {
    const newStartAt = new Date(newStartAtIso);

    const newEndAt = new Date(newStartAt);

    newEndAt.setHours(newEndAt.getHours() + 1);

    this.validateSlot(newStartAt);

    let txResult: {
      result: any;
      notifyOldSlot: boolean;
      oldStartAt?: Date;
      profileId?: string;
    };

    try {
      txResult = await this.prisma.$transaction(
        async (tx) => {
          const profile = await tx.clientProfile.findUnique({
            where: {
              userId,
            },
          });

          if (!profile) {
            throw new NotFoundException('Client not found');
          }

          const booking = await tx.booking.findFirst({
            where: {
              id: bookingId,
              clientId: profile.id,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
            },
            include: {
              client: {
                include: {
                  user: true,
                },
              },
              clientPackage: {
                include: {
                  package: true,
                },
              },
            },
          });

          if (!booking) {
            throw new NotFoundException('Booking not found');
          }

          if (
            this.isIndividualOnlySlot(newStartAt) &&
            !this.isIndividualPackage(booking.clientPackage.package.name)
          ) {
            throw new BadRequestException(
              'This slot is available only for individual packages',
            );
          }

          const oldStartAt = booking.startAt;

          const oldSlotCapacityBeforeReschedule =
            this.getSlotCapacity(oldStartAt);

          const activeBookingsBeforeReschedule = await tx.booking.count({
            where: {
              startAt: oldStartAt,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
            },
          });

          const wasOldSlotFullBeforeReschedule =
            activeBookingsBeforeReschedule >= oldSlotCapacityBeforeReschedule;

          const now = new Date();

          const diffMs = booking.startAt.getTime() - now.getTime();

          const diffHours = diffMs / (1000 * 60 * 60);

          if (diffHours < 3) {
            throw new BadRequestException(
              'Bookings can only be rescheduled at least 3 hours before the session',
            );
          }

          const originalWeekStart = new Date(booking.startAt);

          const originalDay = originalWeekStart.getDay();

          const mondayOffset = originalDay === 0 ? -6 : 1 - originalDay;

          originalWeekStart.setDate(originalWeekStart.getDate() + mondayOffset);

          originalWeekStart.setHours(0, 0, 0, 0);

          const originalWeekEnd = new Date(originalWeekStart);

          originalWeekEnd.setDate(originalWeekStart.getDate() + 6);

          originalWeekEnd.setHours(23, 59, 59, 999);

          if (
            !this.isInsideRange(newStartAt, originalWeekStart, originalWeekEnd)
          ) {
            throw new BadRequestException(
              'Reschedule is only allowed within the same week',
            );
          }

          if (newStartAt.getTime() === booking.startAt.getTime()) {
            throw new BadRequestException('Please select a different slot');
          }

          const existingClientSlot = await tx.booking.findFirst({
            where: {
              clientId: profile.id,
              startAt: newStartAt,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
              id: {
                not: booking.id,
              },
            },
          });

          if (existingClientSlot) {
            throw new BadRequestException('You already booked this slot');
          }

          const blockedSlot = await tx.blockedSlot.findUnique({
            where: { startAt: newStartAt },
          });

          if (blockedSlot) {
            throw new BadRequestException('Selected slot is full');
          }

          const capacity = this.getSlotCapacity(newStartAt);

          const bookingsCount = await tx.booking.count({
            where: {
              startAt: newStartAt,
              status: {
                in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
              },
              id: {
                not: booking.id,
              },
            },
          });

          if (bookingsCount >= capacity) {
            throw new BadRequestException('Selected slot is full');
          }

          const requiresApproval =
            this.toBelgradeDateTime(newStartAt).hour === 21;

          if (requiresApproval) {
            await tx.booking.update({
              where: {
                id: booking.id,
              },
              data: {
                status: BookingStatus.PENDING_APPROVAL,
                requestedStartAt: newStartAt,
                requestedEndAt: newEndAt,
              },
            });

            await tx.notification.create({
              data: {
                userId: booking.client.trainerId,
                bookingId: booking.id,
                type: NotificationType.LATE_RESCHEDULE_REQUEST,
                title: 'Late Session Approval',
                message: `${booking.client.user.firstName} ${booking.client.user.lastName} requested reschedule to ${this.formatBelgradeDateTime(newStartAt)}`,
              },
            });

            // stari slot se ne oslobadja dok trener ne odobri -> nema notifikacije
            return {
              result: {
                success: true,
                pendingApproval: true,
              },
              notifyOldSlot: false,
            };
          }

          const updatedBooking = await tx.booking.update({
            where: {
              id: booking.id,
            },
            data: {
              startAt: newStartAt,
              endAt: newEndAt,
              status: BookingStatus.RESCHEDULED,
            },
          });

          await this.notifyTrainer(
            tx,
            booking.client.trainerId,
            NotificationType.CLIENT_RESCHEDULED,
            'Session Rescheduled',
            `${booking.client.user.firstName} ${booking.client.user.lastName} rescheduled from ${this.formatBelgradeDateTime(oldStartAt)} to ${this.formatBelgradeDateTime(newStartAt)}`,
          );

          return {
            result: updatedBooking,
            notifyOldSlot: wasOldSlotFullBeforeReschedule,
            oldStartAt,
            profileId: profile.id,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10000,
          timeout: 15000,
        },
      );
    } catch (error: any) {
      if (error.code === 'P2034') {
        throw new BadRequestException(
          'This slot was just booked. Please choose another one.',
        );
      }

      throw error;
    }

    // Posle commit-a: greska u notifikaciji ne sme da obori uspesan reschedule
    if (txResult.notifyOldSlot && txResult.oldStartAt && txResult.profileId) {
      try {
        await this.notifyAvailableSlot(txResult.oldStartAt, txResult.profileId);
      } catch (e) {
        this.logger.error('notifyAvailableSlot failed', e as any);
      }
    }

    return txResult.result;
  }

  // Vise ne prima `tx`: radi van transakcije, sa 3 upita umesto 2N+1
  private async notifyAvailableSlot(
    freedStartAt: Date,
    excludingClientId?: string,
  ) {
    // Blokiran termin ostaje zauzet, pa nema obavestenja o slobodnom mestu
    const blockedSlot = await this.prisma.blockedSlot.findUnique({
      where: { startAt: freedStartAt },
    });

    if (blockedSlot) {
      return;
    }

    const capacity = this.getSlotCapacity(freedStartAt);

    const activeBookings = await this.prisma.booking.count({
      where: {
        startAt: freedStartAt,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
      },
    });

    if (activeBookings >= capacity) {
      return;
    }

    const weekStart = new Date(freedStartAt);

    const day = weekStart.getDay();

    const mondayOffset = day === 0 ? -6 : 1 - day;

    weekStart.setDate(weekStart.getDate() + mondayOffset);

    weekStart.setHours(0, 0, 0, 0);

    const weekEnd = new Date(weekStart);

    weekEnd.setDate(weekStart.getDate() + 6);

    weekEnd.setHours(23, 59, 59, 999);

    // 1) samo klijenti sa placenim paketom i preostalim terminima
    const eligibleClients = await this.prisma.clientProfile.findMany({
      where: {
        ...(excludingClientId && { id: { not: excludingClientId } }),
        clientPackages: {
          some: {
            paymentStatus: PaymentStatus.PAID,
            remainingSessions: { gt: 0 },
          },
        },
      },
      select: { id: true, userId: true },
    });

    if (eligibleClients.length === 0) {
      return;
    }

    const clientIds = eligibleClients.map((c) => c.id);

    // 2) ko je vec prijavljen u tom terminu (jedan upit)
    const alreadyBooked = await this.prisma.booking.findMany({
      where: {
        clientId: { in: clientIds },
        startAt: freedStartAt,
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
      },
      select: { clientId: true },
    });

    const bookedSet = new Set(alreadyBooked.map((b) => b.clientId));

    // 3) broj termina po klijentu u toj nedelji (jedan upit)
    const weekly = await this.prisma.booking.groupBy({
      by: ['clientId'],
      where: {
        clientId: { in: clientIds },
        startAt: { gte: weekStart, lte: weekEnd },
        status: {
          in: [BookingStatus.CONFIRMED, BookingStatus.RESCHEDULED],
        },
      },
      _count: { _all: true },
    });

    const weeklyMap = new Map(weekly.map((w) => [w.clientId, w._count._all]));

    const message = `A session at ${this.formatBelgradeDateTime(freedStartAt)} just became available.`;

    const notifications = eligibleClients
      .filter((c) => !bookedSet.has(c.id) && (weeklyMap.get(c.id) ?? 0) < 3)
      .map((c) => ({
        userId: c.userId,
        type: NotificationType.SLOT_AVAILABLE,
        title: 'Spot Available',
        message,
      }));

    if (notifications.length > 0) {
      await this.prisma.notification.createMany({
        data: notifications,
      });
    }
  }

  async getNotifications(userId: string) {
    return this.prisma.notification.findMany({
      where: {
        userId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 20,
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    const notification = await this.prisma.notification.findFirst({
      where: {
        id: notificationId,
        userId,
      },
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    return this.prisma.notification.update({
      where: {
        id: notificationId,
      },
      data: {
        read: true,
      },
    });
  }

  async markAllNotificationsRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: {
        userId,
        read: false,
      },
      data: {
        read: true,
      },
    });

    return {
      success: true,
    };
  }

  private async notifyTrainer(
    tx: Prisma.TransactionClient,
    trainerUserId: string,
    type: NotificationType,
    title: string,
    message: string,
  ) {
    await tx.notification.create({
      data: {
        userId: trainerUserId,
        type,
        title,
        message,
      },
    });
  }

  private isIndividualOnlySlot(startAt: Date) {
    const belgradeDate = this.toBelgradeDateTime(startAt);

    const day = belgradeDate.weekday % 7;
    const hour = belgradeDate.hour;

    const isSaturday = day === 6;

    return hour === 7 || (isSaturday ? hour === 9 : hour === 9 || hour === 11);
  }

  private isIndividualPackage(packageName: string) {
    return ['8 Individual', '12 Individual'].includes(packageName);
  }
}
