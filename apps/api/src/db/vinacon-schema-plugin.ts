import {
  OperationNodeTransformer,
  SchemableIdentifierNode,
  type KyselyPlugin,
  type ReferenceNode,
  type RawNode,
  type TableNode,
} from 'kysely';

const relations = new Set([
  'account', 'area', 'area_assignment', 'audit_log', 'auth_session', 'catalog_version',
  'checklist_item', 'checklist_result', 'crew', 'crew_assignment', 'crew_member', 'crew_report',
  'criterion_result', 'daily_log', 'inspection', 'inspection_criterion', 'inspection_photo',
  'inspection_point', 'inspection_request', 'issue', 'notification', 'progress_update', 'project',
  'project_crew', 'project_member', 'project_section', 'project_threshold', 'review_request',
  'start_exception', 'start_exception_item', 'task', 'task_predecessor', 'task_status_history',
  'task_transition_rule', 'trade', 'v_first_inspection', 'v_inspection_queue',
  'v_task_health', 'v_task_tracking',
  'work_type',
]);

const functions = new Set([
  'area_left_uncovered', 'complete_blockers', 'consecutive_fails', 'crew_open_tasks',
  'latest_conclusion', 'pass_blockers', 'ppc', 'project_crew_open_tasks', 'start_blockers',
  'task_value_at', 'vn_today',
]);

const relationPattern = /\b(FROM|JOIN|UPDATE|INTO|REFERENCES)(\s+)(ONLY\s+)?([a-z_][a-z0-9_$]*)/gi;
const functionPattern = /\b([a-z_][a-z0-9_$]*)(?=\s*\()/gi;

class VinaconSchemaTransformer extends OperationNodeTransformer {
  protected override transformTable(node: TableNode, queryId?: Parameters<OperationNodeTransformer['transformTable']>[1]): TableNode {
    const table = super.transformTable(node, queryId);
    if (table.table.schema) return table;
    return {
      ...table,
      table: SchemableIdentifierNode.createWithSchema('vinacon', table.table.identifier.name),
    };
  }

  protected override transformReference(node: ReferenceNode, queryId?: Parameters<OperationNodeTransformer['transformReference']>[1]): ReferenceNode {
    // A table qualifier here is an alias or a relation reference, not a FROM
    // table. Qualifying it would produce invalid alias.column references.
    return {
      ...node,
      column: this.transformNode(node.column, queryId),
    };
  }

  protected override transformSelectModifier(
    node: Parameters<OperationNodeTransformer['transformSelectModifier']>[0],
    queryId?: Parameters<OperationNodeTransformer['transformSelectModifier']>[1],
  ): ReturnType<OperationNodeTransformer['transformSelectModifier']> {
    const modifier = super.transformSelectModifier(node, queryId);
    if (!node.of?.length) return modifier;

    // PostgreSQL only accepts unqualified relation names in FOR UPDATE OF.
    // The schema plugin also visits these table nodes, so keep their original names.
    return {
      ...modifier,
      of: node.of,
    };
  }

  protected override transformRaw(node: RawNode, queryId?: Parameters<OperationNodeTransformer['transformRaw']>[1]): RawNode {
    const raw = super.transformRaw(node, queryId);
    return {
      ...raw,
      sqlFragments: raw.sqlFragments.map(qualifyRawSql),
    };
  }
}

function qualifyRawSql(fragment: string): string {
  const standaloneRelation = fragment.trim();
  if (/^[a-z_][a-z0-9_$]*$/i.test(standaloneRelation) && relations.has(standaloneRelation.toLowerCase())) {
    return fragment.replace(standaloneRelation, `vinacon.${standaloneRelation}`);
  }

  const withRelations = fragment.replace(relationPattern, (match, keyword: string, whitespace: string, only: string | undefined, name: string) => {
    if (!relations.has(name.toLowerCase())) return match;
    return `${keyword}${whitespace}${only ?? ''}vinacon.${name}`;
  });

  return withRelations.replace(functionPattern, (match, name: string, offset: number, source: string) => {
    if (!functions.has(name.toLowerCase()) || source[offset - 1] === '.') return match;
    return `vinacon.${match}`;
  });
}

const transformer = new VinaconSchemaTransformer();

export const vinaconSchemaPlugin: KyselyPlugin = {
  transformQuery({ node, queryId }) {
    return transformer.transformNode(node, queryId);
  },
  async transformResult({ result }) {
    return result;
  },
};
