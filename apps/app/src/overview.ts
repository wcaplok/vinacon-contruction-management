import { z } from 'zod';

const idList = z.array(z.number());

export const overviewSchema = z.object({
  generatedAt: z.string(),
  tasksByStatus: z.record(z.string(), z.number()),
  totalTaskCount: z.number(),
  cancelledTaskCount: z.number(),
  completionByArea: z.array(z.object({
    areaId: z.number(),
    sectionId: z.number(),
    areaCode: z.string(),
    areaName: z.string(),
    sectionCode: z.string(),
    sectionName: z.string(),
    completedCount: z.number(),
    totalActiveCount: z.number(),
    completionRate: z.number().nullable(),
    openIssueCount: z.number(),
    activeTaskIds: idList,
    completedTaskIds: idList,
    openIssueIds: idList,
    openIssueTaskIds: idList,
  })),
  overdueCount: z.number(),
  overdueTaskIds: idList,
  openIssuesByLevel: z.record(z.string(), z.number()),
  overdueIssuesByLevel: z.record(z.string(), z.number()),
  openIssueIdsByLevel: z.record(z.string(), idList),
  openIssueTaskIdsByLevel: z.record(z.string(), idList),
  overdueIssueIdsByLevel: z.record(z.string(), idList),
  overdueIssues: z.number(),
  overdueIssueIds: idList,
  overdueIssueTaskIds: idList,
  queueCount: z.number(),
  longestWaitHours: z.number().nullable(),
  queueRequestIds: idList,
  queueTaskIds: idList,
  firstPassRateThisWeek: z.object({
    rate: z.number().nullable(),
    passedCount: z.number(),
    totalCount: z.number(),
    taskIds: idList,
    weekStart: z.string(),
    weekEnd: z.string(),
  }),
});

export type OverviewData = z.infer<typeof overviewSchema>;

export const projectSummarySchema = z.object({
  project: z.object({
    code: z.string(),
    name: z.string(),
    status: z.string(),
    plannedStartDate: z.string().nullable(),
    plannedEndDate: z.string().nullable(),
  }),
});
