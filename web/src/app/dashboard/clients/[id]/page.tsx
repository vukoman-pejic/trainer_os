'use client';

import { useEffect, useState } from 'react';
import {
  Mail,
  Phone,
  Target,
  HeartPulse,
  StickyNote,
  Calendar,
  Pencil,
} from 'lucide-react';
import { useParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { TrainerLayout } from '../../../../components/layouts/trainer-layout';
import { Card } from '../../../../components/ui/card';
import { Input } from '../../../../components/ui/input';
import { apiFetch } from '../../../../lib/api';
import { APP_TIME_ZONE, getSlotOptions, toUtcIso } from '../../../../lib/slots';
import { useAuthGuard } from '../../../../hooks/use-auth-guard';
import { Button } from '../../../../components/ui/button';
import { DateTime } from 'luxon';

type ClientDetails = {
  id: string;
  notes?: string | null;
  injuries?: string | null;
  goals?: string | null;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string | null;
  };
  clientPackages: {
    id: string;
    remainingSessions: number;
    paymentStatus: 'PAID' | 'UNPAID';
    package: {
      id: string;
      name: string;
      sessionCount: number;
    };
  }[];
  upcomingSessions: Booking[];
  pastSessions: Booking[];
};

type PackageOption = {
  id: string;
  name: string;
  sessionCount: number;
};

type Booking = {
  id: string;
  startAt: string;
  endAt: string;
  status: string;

  workoutTemplate?: {
    id: string;
    name: string;
    type: 'HERCULES' | 'REFORMER';
    content: string;
  } | null;

  workoutLog?: {
    notes?: string | null;

    exercises: {
      id: string;
      name: string;
      weight?: number | null;
      reps?: number | null;
      notes?: string | null;
    }[];
  } | null;
};

export default function ClientDetailsPage() {
  const authorized = useAuthGuard({
    requiredRole: 'TRAINER',
  });

  const router = useRouter();

  const params = useParams();
  const clientId = params.id as string;

  const today = new Date();
  const todayDate = today.toISOString().split('T')[0];

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);

  const defaultDate = tomorrow.toISOString().split('T')[0];

  const [client, setClient] = useState<ClientDetails | null>(null);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [workouts, setWorkouts] = useState<
    {
      id: string;
      name: string;
      type: 'HERCULES' | 'REFORMER';
    }[]
  >([]);
  const [workoutSavingId, setWorkoutSavingId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletingClient, setDeletingClient] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [selectedWorkouts, setSelectedWorkouts] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageOption | null>(
    null,
  );
  const [showAssignConfirm, setShowAssignConfirm] = useState(false);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [cancelLoadingId, setCancelLoadingId] = useState<string | null>(null);
  const [rescheduleBookingId, setRescheduleBookingId] = useState<string | null>(
    null,
  );
  const [rescheduleDate, setRescheduleDate] = useState(defaultDate);
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const [selectedDate, setSelectedDate] = useState(defaultDate);
  const [selectedTime, setSelectedTime] = useState('');
  const [error, setError] = useState('');
  const [showWorkoutLogModal, setShowWorkoutLogModal] = useState(false);

  const [selectedBookingForLog, setSelectedBookingForLog] =
    useState<Booking | null>(null);

  const [exerciseLogs, setExerciseLogs] = useState<
    {
      name: string;
      weight?: string;
      reps?: string;
    }[]
  >([]);

  const [workoutLogNotes, setWorkoutLogNotes] = useState('');

  const [savingWorkoutLog, setSavingWorkoutLog] = useState(false);

  // Izmena imena
  const [showEditName, setShowEditName] = useState(false);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [savingName, setSavingName] = useState(false);

  // Izmena paketa i placanja
  const [changePackageId, setChangePackageId] = useState('');
  const [showChangeConfirm, setShowChangeConfirm] = useState(false);
  const [changingPackage, setChangingPackage] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);

  async function loadClientData() {
    const clientData = await apiFetch(`/clients/${clientId}`);

    const packagesData = await apiFetch('/packages');

    const workoutsData = await apiFetch('/workouts');

    setClient(clientData);
    setPackages(packagesData);
    setWorkouts(workoutsData);

    const initialSelections: Record<string, string> = {};

    [...clientData.upcomingSessions, ...clientData.pastSessions].forEach(
      (booking: any) => {
        initialSelections[booking.id] = booking.workoutTemplate?.id || '';
      },
    );

    setSelectedWorkouts(initialSelections);
  }

  async function assignPackage() {
    if (!selectedPackage) return;

    try {
      setAssigning(true);

      await apiFetch(`/clients/${clientId}/packages`, {
        method: 'POST',
        body: JSON.stringify({
          packageId: selectedPackage.id,
        }),
      });

      setShowAssignConfirm(false);
      setSelectedPackage(null);

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setAssigning(false);
    }
  }

  async function updatePayment(
    clientPackageId: string,
    paymentStatus: 'PAID' | 'UNPAID',
  ) {
    if (paymentLoading) return;

    try {
      setPaymentLoading(true);

      await apiFetch(`/client-packages/${clientPackageId}/payment`, {
        method: 'PATCH',
        body: JSON.stringify({
          paymentStatus,
        }),
      });

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setPaymentLoading(false);
    }
  }

  async function changePackage() {
    const current = client?.clientPackages[0];

    if (!current || !changePackageId) return;

    try {
      setChangingPackage(true);

      await apiFetch(`/client-packages/${current.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          packageId: changePackageId,
        }),
      });

      setShowChangeConfirm(false);
      setChangePackageId('');

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setChangingPackage(false);
    }
  }

  function openEditName() {
    if (!client) return;

    setEditFirstName(client.user.firstName);
    setEditLastName(client.user.lastName);
    setShowEditName(true);
  }

  async function saveName() {
    if (!editFirstName.trim() || !editLastName.trim()) {
      alert('First and last name are required');
      return;
    }

    try {
      setSavingName(true);

      await apiFetch(`/clients/${clientId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
        }),
      });

      setShowEditName(false);

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSavingName(false);
    }
  }

  async function createBooking() {
    if (!selectedDate || !selectedTime) {
      alert('Select date and time');
      return;
    }

    try {
      setBookingLoading(true);

      const isoDate = toUtcIso(selectedDate, selectedTime);

      await apiFetch('/bookings', {
        method: 'POST',
        body: JSON.stringify({
          clientId,
          startAt: isoDate,
        }),
      });

      setSelectedDate(defaultDate);
      setSelectedTime('');

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setBookingLoading(false);
    }
  }

  async function cancelBooking(bookingId: string) {
    try {
      setCancelLoadingId(bookingId);

      await apiFetch(`/bookings/${bookingId}/cancel`, {
        method: 'PATCH',
      });

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setCancelLoadingId(null);
    }
  }

  async function rescheduleBooking() {
    if (!rescheduleBookingId || !rescheduleDate || !rescheduleTime) {
      alert('Select date and time');
      return;
    }

    try {
      setRescheduleLoading(true);

      const isoDate = toUtcIso(rescheduleDate, rescheduleTime);

      await apiFetch(`/bookings/${rescheduleBookingId}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({
          startAt: isoDate,
        }),
      });

      setRescheduleBookingId(null);
      setRescheduleDate(defaultDate);
      setRescheduleTime('');

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setRescheduleLoading(false);
    }
  }

  async function assignWorkout(bookingId: string) {
    try {
      setWorkoutSavingId(bookingId);

      await apiFetch(`/bookings/${bookingId}/workout`, {
        method: 'PATCH',
        body: JSON.stringify({
          workoutTemplateId: selectedWorkouts[bookingId] || null,
        }),
      });

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setWorkoutSavingId(null);
    }
  }

  function openWorkoutLogModal(booking: Booking) {
    if (!booking.workoutTemplate) {
      alert('Assign a workout before recording results.');
      return;
    }

    const exercises = booking.workoutTemplate.content
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((exercise) => ({
        name: exercise,
        weight: '',
        reps: '',
      }));

    setSelectedBookingForLog(booking);
    setExerciseLogs(exercises);
    setWorkoutLogNotes('');
    setShowWorkoutLogModal(true);
  }

  async function saveWorkoutLog() {
    if (!selectedBookingForLog) return;

    try {
      setSavingWorkoutLog(true);

      await apiFetch(`/bookings/${selectedBookingForLog.id}/workout-log`, {
        method: 'POST',
        body: JSON.stringify({
          notes: workoutLogNotes,
          exercises: exerciseLogs.map((exercise) => ({
            name: exercise.name,
            weight: exercise.weight ? Number(exercise.weight) : undefined,
            reps: exercise.reps ? Number(exercise.reps) : undefined,
          })),
        }),
      });

      setShowWorkoutLogModal(false);

      await loadClientData();
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSavingWorkoutLog(false);
    }
  }

  async function resetClientPassword() {
    try {
      setResettingPassword(true);

      const data = await apiFetch(`/clients/${clientId}/reset-password`, {
        method: 'PATCH',
      });

      alert(`Temporary password: ${data.tempPassword}`);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setResettingPassword(false);
    }
  }

  async function deleteClient() {
    try {
      setDeletingClient(true);

      await apiFetch(`/clients/${clientId}`, {
        method: 'DELETE',
      });

      router.push('/dashboard/clients');
    } catch (err: any) {
      alert(err.message);
    } finally {
      setDeletingClient(false);
    }
  }

  function formatBookingDate(date: string) {
    return DateTime.fromISO(date, {
      zone: 'utc',
    })
      .setZone(APP_TIME_ZONE)
      .toFormat('dd.MM.yyyy. HH:mm');
  }

  useEffect(() => {
    if (!authorized) return;

    async function init() {
      try {
        await loadClientData();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    init();
  }, [authorized, clientId]);

  if (!authorized) {
    return null;
  }

  const activePackage = client?.clientPackages?.[0] ?? null;

  const targetPackage =
    packages.find((pkg) => pkg.id === changePackageId) ?? null;

  return (
    <TrainerLayout>
      {loading && <Card className="p-8 text-slate-400">Loading client...</Card>}

      {error && <Card className="p-8 text-red-400">{error}</Card>}

      {client && (
        <>
          <div className="mb-6 flex flex-col gap-4 md:mb-8 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h1 className="break-words text-3xl font-bold md:text-4xl">
                {client?.user?.firstName} {client?.user?.lastName}
              </h1>

              <p className="mt-2 text-sm text-slate-400 md:text-base">
                Client details and session overview
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:flex">
              <Button
                variant="ghost"
                onClick={openEditName}
                className="w-full lg:w-auto"
              >
                <Pencil size={16} />
                Edit Name
              </Button>

              <Button
                variant="ghost"
                disabled={resettingPassword}
                onClick={resetClientPassword}
                className="w-full lg:w-auto"
              >
                {resettingPassword ? 'Resetting...' : 'Reset Password'}
              </Button>

              <Button
                variant="ghost"
                onClick={() => setShowDeleteConfirm(true)}
                className="w-full lg:w-auto"
              >
                Delete Client
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
            <Card className="p-5 md:p-6">
              <h2 className="mb-5 text-lg font-semibold md:mb-6 md:text-xl">
                Basic Information
              </h2>

              <div className="space-y-4 text-slate-300">
                <div className="flex min-w-0 items-center gap-3">
                  <Mail size={18} className="shrink-0" />
                  <span className="break-all">{client.user.email}</span>
                </div>

                <div className="flex min-w-0 items-center gap-3">
                  <Phone size={18} className="shrink-0" />
                  <span className="break-words">
                    {client.user.phone || 'No phone'}
                  </span>
                </div>
              </div>
            </Card>

            <Card className="p-5 md:p-6">
              <h2 className="mb-5 text-lg font-semibold md:mb-6 md:text-xl">
                Fitness Profile
              </h2>

              <div className="space-y-5">
                <div>
                  <div className="mb-2 flex items-center gap-2 text-slate-400">
                    <Target size={16} />
                    Goals
                  </div>

                  <p>{client.goals || 'No goals set'}</p>
                </div>

                <div>
                  <div className="mb-2 flex items-center gap-2 text-slate-400">
                    <HeartPulse size={16} />
                    Injuries
                  </div>

                  <p>{client.injuries || 'No injuries reported'}</p>
                </div>

                <div>
                  <div className="mb-2 flex items-center gap-2 text-slate-400">
                    <StickyNote size={16} />
                    Notes
                  </div>

                  <p>{client.notes || 'No notes available'}</p>
                </div>
              </div>
            </Card>
          </div>

          <div className="mt-6 md:mt-8">
            <Card className="p-5 md:p-6">
              <h2 className="mb-5 text-lg font-semibold md:mb-6 md:text-xl">
                Package Management
              </h2>

              {activePackage ? (
                <div className="space-y-5">
                  <div>
                    <p className="break-words text-xl font-bold md:text-2xl">
                      {activePackage.package.name}
                    </p>

                    <p className="mt-2 text-sm text-slate-400 md:text-base">
                      Remaining sessions: {activePackage.remainingSessions}
                    </p>

                    <p className="mt-2 text-sm text-slate-400 md:text-base">
                      Payment:{' '}
                      <span
                        className={
                          activePackage.paymentStatus === 'PAID'
                            ? 'font-semibold text-emerald-400'
                            : 'font-semibold text-red-400'
                        }
                      >
                        {activePackage.paymentStatus}
                      </span>
                    </p>
                  </div>

                  <div>
                    {activePackage.paymentStatus === 'UNPAID' ? (
                      <Button
                        disabled={paymentLoading}
                        onClick={() => updatePayment(activePackage.id, 'PAID')}
                      >
                        {paymentLoading ? 'Saving...' : 'Mark Paid'}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        disabled={paymentLoading}
                        onClick={() =>
                          updatePayment(activePackage.id, 'UNPAID')
                        }
                      >
                        {paymentLoading ? 'Saving...' : 'Mark Unpaid'}
                      </Button>
                    )}
                  </div>

                  <div className="border-t border-white/10 pt-5">
                    <p className="mb-3 text-sm font-medium">Change package</p>

                    <div className="flex flex-col gap-3 sm:flex-row">
                      <select
                        value={changePackageId}
                        onChange={(e) => setChangePackageId(e.target.value)}
                        className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                      >
                        <option value="">Select package</option>

                        {packages
                          .filter((pkg) => pkg.id !== activePackage.package.id)
                          .map((pkg) => (
                            <option key={pkg.id} value={pkg.id}>
                              {pkg.name} ({pkg.sessionCount} sessions)
                            </option>
                          ))}
                      </select>

                      <Button
                        className="w-full sm:w-auto"
                        disabled={!changePackageId || changingPackage}
                        onClick={() => setShowChangeConfirm(true)}
                      >
                        Change Package
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-slate-400">No active package assigned</p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap">
                    {packages.map((pkg) => (
                      <Button
                        key={pkg.id}
                        disabled={assigning}
                        onClick={() => {
                          setSelectedPackage(pkg);
                          setShowAssignConfirm(true);
                        }}
                        className="w-full lg:w-auto"
                      >
                        {pkg.name}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6 md:mt-8">
            <Card className="p-5 md:p-6">
              <h2 className="mb-5 flex items-center gap-2 text-lg font-semibold md:mb-6 md:text-xl">
                <Calendar size={20} />
                Book Training
              </h2>

              <div className="space-y-4">
                <input
                  type="date"
                  min={todayDate}
                  value={selectedDate}
                  onChange={(e) => {
                    const value = e.target.value;

                    setSelectedDate(value);

                    if (!getSlotOptions(value).includes(selectedTime)) {
                      setSelectedTime('');
                    }
                  }}
                  className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                />

                <select
                  value={selectedTime}
                  onChange={(e) => setSelectedTime(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                >
                  <option value="">Select time</option>

                  {getSlotOptions(selectedDate).map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>

                <Button
                  disabled={
                    bookingLoading || client.clientPackages.length === 0
                  }
                  onClick={createBooking}
                  className="w-full"
                >
                  {bookingLoading ? 'Booking...' : 'Book Session'}
                </Button>
              </div>
            </Card>

            <Card className="p-5 md:p-6">
              <h2 className="mb-5 text-lg font-semibold md:mb-6 md:text-xl">
                Upcoming Sessions
              </h2>

              <div className="space-y-3">
                {client.upcomingSessions.length === 0 ? (
                  <p className="text-slate-400">No bookings yet</p>
                ) : (
                  client.upcomingSessions.map((booking) => (
                    <div
                      key={booking.id}
                      className="rounded-xl border border-white/10 p-4"
                    >
                      <p className="font-semibold">
                        {formatBookingDate(booking.startAt)}
                      </p>
                      {booking.workoutTemplate ? (
                        <p className="mt-2 text-sm text-violet-300">
                          {booking.workoutTemplate.name} (
                          {booking.workoutTemplate.type})
                        </p>
                      ) : (
                        <p className="mt-2 text-sm text-slate-500">
                          No workout assigned
                        </p>
                      )}

                      <div className="mt-4 space-y-3">
                        <select
                          value={selectedWorkouts[booking.id] || ''}
                          onChange={(e) =>
                            setSelectedWorkouts((prev) => ({
                              ...prev,
                              [booking.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                        >
                          <option value="">No workout</option>

                          {workouts.map((workout) => (
                            <option key={workout.id} value={workout.id}>
                              {workout.name} ({workout.type})
                            </option>
                          ))}
                        </select>

                        <Button
                          size="default"
                          className="w-full"
                          disabled={workoutSavingId === booking.id}
                          onClick={() => assignWorkout(booking.id)}
                        >
                          {workoutSavingId === booking.id
                            ? 'Saving...'
                            : 'Save Workout'}
                        </Button>
                      </div>

                      {rescheduleBookingId === booking.id ? (
                        <div className="mt-4 space-y-3">
                          <input
                            type="date"
                            min={todayDate}
                            value={rescheduleDate}
                            onChange={(e) => {
                              const value = e.target.value;

                              setRescheduleDate(value);

                              if (
                                !getSlotOptions(value).includes(rescheduleTime)
                              ) {
                                setRescheduleTime('');
                              }
                            }}
                            className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                          />

                          <select
                            value={rescheduleTime}
                            onChange={(e) => setRescheduleTime(e.target.value)}
                            className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                          >
                            <option value="">Select time</option>

                            {getSlotOptions(rescheduleDate).map((slot) => (
                              <option key={slot} value={slot}>
                                {slot}
                              </option>
                            ))}
                          </select>

                          <div className="grid grid-cols-2 gap-2 sm:flex">
                            <Button
                              size="default"
                              className="w-full sm:w-auto"
                              disabled={rescheduleLoading}
                              onClick={rescheduleBooking}
                            >
                              {rescheduleLoading ? 'Saving...' : 'Save'}
                            </Button>

                            <Button
                              size="default"
                              className="w-full sm:w-auto"
                              variant="ghost"
                              onClick={() => {
                                setRescheduleBookingId(null);
                                setRescheduleTime('');
                              }}
                            >
                              Close
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-sm text-slate-400">
                            {booking.status}
                          </p>

                          <div className="grid grid-cols-2 gap-2 sm:flex">
                            <Button
                              size="default"
                              className="w-full sm:w-auto"
                              variant="ghost"
                              onClick={() => {
                                setRescheduleBookingId(booking.id);
                                setRescheduleDate(defaultDate);
                              }}
                            >
                              Reschedule
                            </Button>

                            <Button
                              size="default"
                              className="w-full sm:w-auto"
                              variant="ghost"
                              disabled={cancelLoadingId === booking.id}
                              onClick={() => cancelBooking(booking.id)}
                            >
                              {cancelLoadingId === booking.id
                                ? 'Cancelling...'
                                : 'Cancel'}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
            <Card className="p-5 md:p-6">
              <h2 className="mb-5 text-lg font-semibold md:mb-6 md:text-xl">
                Past Sessions
              </h2>

              <div className="space-y-3">
                {client.pastSessions.length === 0 ? (
                  <p className="text-slate-400">No completed sessions yet</p>
                ) : (
                  client.pastSessions.map((booking) => (
                    <div
                      key={booking.id}
                      className="rounded-xl border border-white/10 p-4"
                    >
                      <p className="font-semibold">
                        {formatBookingDate(booking.startAt)}
                      </p>

                      {booking.workoutTemplate ? (
                        <p className="mt-2 text-sm text-violet-300">
                          {booking.workoutTemplate.name} (
                          {booking.workoutTemplate.type})
                        </p>
                      ) : (
                        <p className="mt-2 text-sm text-slate-500">
                          No workout assigned
                        </p>
                      )}

                      <div className="mt-4 space-y-3">
                        <select
                          value={selectedWorkouts[booking.id] || ''}
                          onChange={(e) =>
                            setSelectedWorkouts((prev) => ({
                              ...prev,
                              [booking.id]: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                        >
                          <option value="">No workout</option>

                          {workouts.map((workout) => (
                            <option key={workout.id} value={workout.id}>
                              {workout.name} ({workout.type})
                            </option>
                          ))}
                        </select>

                        <Button
                          size="default"
                          className="w-full"
                          disabled={workoutSavingId === booking.id}
                          onClick={() => assignWorkout(booking.id)}
                        >
                          {workoutSavingId === booking.id
                            ? 'Saving...'
                            : 'Save Workout'}
                        </Button>
                      </div>

                      {booking.workoutLog?.exercises?.length ? (
                        <div className="mt-4 rounded-xl border border-green-500/20 p-3">
                          <p className="mb-2 text-sm font-semibold text-green-400">
                            Results Recorded
                          </p>

                          {booking.workoutLog.exercises.map((exercise) => (
                            <p
                              key={exercise.id}
                              className="text-sm text-slate-300"
                            >
                              {exercise.name}
                              {exercise.weight ? ` • ${exercise.weight}kg` : ''}
                              {exercise.reps ? ` x ${exercise.reps}` : ''}
                            </p>
                          ))}
                        </div>
                      ) : booking.workoutTemplate ? (
                        <Button
                          className="mt-4 w-full sm:w-auto"
                          onClick={() => openWorkoutLogModal(booking)}
                        >
                          Record Results
                        </Button>
                      ) : (
                        <p className="mt-4 text-sm text-slate-500">
                          Assign a workout before recording results.
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </>
      )}

      {showEditName && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/70 p-4 md:items-center">
          <Card className="w-full max-w-md p-5 md:p-6">
            <h2 className="text-xl font-semibold">Edit Client Name</h2>

            <div className="mt-5 space-y-3">
              <Input
                placeholder="First name"
                value={editFirstName}
                onChange={(e) => setEditFirstName(e.target.value)}
              />

              <Input
                placeholder="Last name"
                value={editLastName}
                onChange={(e) => setEditLastName(e.target.value)}
              />
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => setShowEditName(false)}
              >
                Cancel
              </Button>

              <Button
                className="flex-1"
                disabled={
                  savingName || !editFirstName.trim() || !editLastName.trim()
                }
                onClick={saveName}
              >
                {savingName ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showChangeConfirm && activePackage && targetPackage && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/70 p-4 md:items-center">
          <Card className="w-full max-w-md p-5 md:p-6">
            <h2 className="text-xl font-semibold">Change Package</h2>

            <div className="mt-5 space-y-3 text-slate-300">
              <p>
                <span className="text-slate-400">Client:</span>{' '}
                {client?.user?.firstName} {client?.user?.lastName}
              </p>

              <p>
                <span className="text-slate-400">From:</span>{' '}
                {activePackage.package.name}
              </p>

              <p>
                <span className="text-slate-400">To:</span> {targetPackage.name}
              </p>
            </div>

            <p className="mt-4 text-sm text-slate-400">
              Remaining sessions will be recalculated:{' '}
              {targetPackage.sessionCount} minus sessions already used.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => setShowChangeConfirm(false)}
              >
                Cancel
              </Button>

              <Button
                className="flex-1"
                disabled={changingPackage}
                onClick={changePackage}
              >
                {changingPackage ? 'Saving...' : 'Confirm Change'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/70 p-4 md:items-center">
          <Card className="w-full max-w-md p-5 md:p-6">
            <h2 className="text-xl font-semibold">Delete Client</h2>

            <p className="mt-4 text-slate-400">
              This will permanently remove the client, bookings, packages and
              history.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => setShowDeleteConfirm(false)}
              >
                Cancel
              </Button>

              <Button
                variant="ghost"
                className="flex-1"
                disabled={deletingClient}
                onClick={deleteClient}
              >
                {deletingClient ? 'Deleting...' : 'Delete Client'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showAssignConfirm && selectedPackage && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/70 p-4 md:items-center">
          <Card className="w-full max-w-md p-5 md:p-6">
            <h2 className="text-xl font-semibold">Assign Package</h2>

            <div className="mt-5 space-y-3 text-slate-300">
              <p>
                <span className="text-slate-400">Client:</span>{' '}
                {client?.user?.firstName} {client?.user?.lastName}
              </p>

              <p>
                <span className="text-slate-400">Package:</span>{' '}
                {selectedPackage.name}
              </p>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => {
                  setShowAssignConfirm(false);
                  setSelectedPackage(null);
                }}
              >
                Cancel
              </Button>

              <Button
                className="flex-1"
                disabled={assigning}
                onClick={assignPackage}
              >
                {assigning ? 'Assigning...' : 'Confirm Assignment'}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {showWorkoutLogModal && selectedBookingForLog && (
        <div className="fixed inset-0 z-[99999] flex items-end justify-center bg-black/70 p-4 md:items-center">
          <Card className="max-h-[85vh] w-full max-w-2xl overflow-y-auto p-5 md:p-6">
            <h2 className="text-xl font-semibold">Workout Results</h2>

            <div className="mt-6 space-y-4">
              {exerciseLogs.map((exercise, index) => (
                <div
                  key={index}
                  className="rounded-xl border border-white/10 p-4"
                >
                  <p className="mb-3 font-medium">{exercise.name}</p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      placeholder="Weight (kg)"
                      value={exercise.weight || ''}
                      onChange={(e) => {
                        const copy = [...exerciseLogs];

                        copy[index].weight = e.target.value;

                        setExerciseLogs(copy);
                      }}
                      className="rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                    />

                    <input
                      placeholder="Reps"
                      value={exercise.reps || ''}
                      onChange={(e) => {
                        const copy = [...exerciseLogs];

                        copy[index].reps = e.target.value;

                        setExerciseLogs(copy);
                      }}
                      className="rounded-xl border border-white/10 bg-black/20 px-4 py-3"
                    />
                  </div>
                </div>
              ))}

              <textarea
                placeholder="Session notes..."
                value={workoutLogNotes}
                onChange={(e) => setWorkoutLogNotes(e.target.value)}
                className="min-h-[120px] w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3"
              />

              <div className="grid grid-cols-2 gap-3">
                <Button
                  variant="ghost"
                  className="flex-1"
                  onClick={() => setShowWorkoutLogModal(false)}
                >
                  Cancel
                </Button>

                <Button
                  className="flex-1"
                  disabled={savingWorkoutLog}
                  onClick={saveWorkoutLog}
                >
                  {savingWorkoutLog ? 'Saving...' : 'Save Results'}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </TrainerLayout>
  );
}
