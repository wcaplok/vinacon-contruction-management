import type { Trx } from '../db/withAction';

interface DoneReportHistory {
  taskId: string;
  action: string;
  changedAt: Date;
}

export async function loadWithdrawDoneAllowed(
  executor: Pick<Trx, 'selectFrom'>,
  taskIds: readonly string[],
): Promise<Set<string>> {
  if (taskIds.length === 0) return new Set();

  const histories = await executor.selectFrom('task_status_history')
    .select(['task_id as taskId', 'action', 'changed_at as changedAt'])
    .where('task_id', 'in', [...taskIds])
    .where('to_status', '=', 'CONSTRUCTION_DONE')
    .where('action', 'in', ['REPORT_DONE', 'REPORT_FIXED', 'REOPEN'])
    .orderBy('id', 'desc')
    .execute();
  const latestByTask = new Map<string, DoneReportHistory>();
  for (const history of histories) {
    const taskId = String(history.taskId);
    if (!latestByTask.has(taskId)) {
      latestByTask.set(taskId, {
        taskId,
        action: history.action,
        changedAt: history.changedAt,
      });
    }
  }

  const reportable = [...latestByTask.values()].filter((history) => history.action !== 'REOPEN');
  if (reportable.length === 0) return new Set();

  const inspections = await executor.selectFrom('inspection as inspection')
    .select('inspection.task_id as taskId')
    .where((eb) => eb.or(reportable.map((history) => eb.and([
      eb('inspection.task_id', '=', history.taskId),
      eb('inspection.received_at', '>', history.changedAt),
    ]))))
    .execute();
  const inspectedTaskIds = new Set(inspections.map((inspection) => String(inspection.taskId)));
  return new Set(reportable.map((history) => history.taskId).filter((taskId) => !inspectedTaskIds.has(taskId)));
}

export interface CrewReportAvailability {
  crewStillPresent: Set<string>;
  reopenedAndCrewGone: Set<string>;
}

export async function loadCrewReportAvailability(
  executor: Pick<Trx, 'selectFrom'>,
  taskIds: readonly string[],
): Promise<CrewReportAvailability> {
  if (taskIds.length === 0) return { crewStillPresent: new Set(), reopenedAndCrewGone: new Set() };

  const assignments = await executor.selectFrom('task as task')
    .leftJoin('crew_assignment as assignment', (join) => join
      .onRef('assignment.task_id', '=', 'task.id')
      .on('assignment.revoked_at', 'is', null))
    .leftJoin('crew as crew', 'crew.id', 'assignment.crew_id')
    .select([
      'task.id as taskId',
      'task.project_id as projectId',
      'assignment.crew_id as crewId',
      'crew.status as crewStatus',
    ])
    .where('task.id', 'in', [...taskIds])
    .execute();
  const projectIds = [...new Set(assignments.map((row) => String(row.projectId)))];
  const crewIds = [...new Set(assignments.flatMap((row) => row.crewId === null ? [] : [String(row.crewId)]))];
  const [projectCrews, reopenHistory] = await Promise.all([
    projectIds.length > 0 && crewIds.length > 0
      ? executor.selectFrom('project_crew')
        .select(['id', 'project_id as projectId', 'crew_id as crewId', 'left_on as leftOn'])
        .where('project_id', 'in', projectIds)
        .where('crew_id', 'in', crewIds)
        .orderBy('joined_on', 'desc')
        .orderBy('id', 'desc')
        .execute()
      : Promise.resolve([]),
    executor.selectFrom('task_status_history')
      .select('task_id as taskId')
      .where('task_id', 'in', [...taskIds])
      .where('action', '=', 'REOPEN')
      .execute(),
  ]);
  const latestProjectCrew = new Map<string, (typeof projectCrews)[number]>();
  for (const projectCrew of projectCrews) {
    const key = `${projectCrew.projectId}:${projectCrew.crewId}`;
    if (!latestProjectCrew.has(key)) latestProjectCrew.set(key, projectCrew);
  }
  const reopenedTaskIds = new Set(reopenHistory.map((row) => String(row.taskId)));
  const crewStillPresent = new Set<string>();
  const reopenedAndCrewGone = new Set<string>();
  for (const assignment of assignments) {
    if (assignment.crewId === null) continue;
    const taskId = String(assignment.taskId);
    const projectCrew = latestProjectCrew.get(`${assignment.projectId}:${assignment.crewId}`);
    const isPresent = assignment.crewStatus === 'ACTIVE' && projectCrew?.leftOn === null;
    if (isPresent) crewStillPresent.add(taskId);
    else if (reopenedTaskIds.has(taskId)) reopenedAndCrewGone.add(taskId);
  }
  return { crewStillPresent, reopenedAndCrewGone };
}
