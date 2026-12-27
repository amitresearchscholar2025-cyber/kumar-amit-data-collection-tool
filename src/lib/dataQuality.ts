import type {
  DataQualityIssue,
  QuestionnaireVersion,
  SurveyResponse,
} from '../types';
import { evaluateCondition, evaluateConsistencyExpression, isNumeric } from './logic';
import { generateId } from './security';

export interface QualityReportSummary {
  totalRecords: number;
  cleanRecords: number;
  recordsWithErrors: number;
  recordsWithWarnings: number;
  duplicateRespondents: number;
  duplicateHouseholds: number;
  completenessScore: number; // 0-100
  issues: DataQualityIssue[];
}

export function getEffectiveAnswers(response: SurveyResponse): Record<string, unknown> {
  return {
    ...response.answers,
    ...(response.cleanedOverrides || {}),
  };
}

export function runDataQualityAudit(
  projectId: string,
  responses: SurveyResponse[],
  versionsMap: Map<string, QuestionnaireVersion>,
  existingIssuesMap?: Map<string, DataQualityIssue>
): QualityReportSummary {
  const now = new Date().toISOString();
  const issues: DataQualityIssue[] = [];
  const respIdCounts = new Map<string, string[]>();
  const hhIdCounts = new Map<string, string[]>();
  const fingerprintCounts = new Map<string, string[]>();

  let totalRequiredSlots = 0;
  let filledRequiredSlots = 0;

  const pushIssue = (
    item: Omit<DataQualityIssue, 'id' | 'projectId' | 'status' | 'createdAt'>
  ) => {
    const key = `${item.responseId}|${item.ruleType}|${item.field || ''}|${item.message}`;
    const prev = existingIssuesMap?.get(key);
    issues.push({
      ...item,
      id: prev?.id || generateId('dqi'),
      projectId,
      status: prev?.status || 'open',
      resolvedBy: prev?.resolvedBy,
      resolvedAt: prev?.resolvedAt,
      note: prev?.note,
      createdAt: prev?.createdAt || now,
    });
  };

  for (const r of responses) {
    const ans = getEffectiveAnswers(r);
    const ver = versionsMap.get(r.questionnaireVersionId);

    // Track duplicates
    if (r.respondentId) {
      const list = respIdCounts.get(r.respondentId) || [];
      list.push(r.id);
      respIdCounts.set(r.respondentId, list);
    }
    if (r.householdId) {
      const list = hhIdCounts.get(r.householdId) || [];
      list.push(r.id);
      hhIdCounts.set(r.householdId, list);
    }

    // Suspicious identical payload fingerprint (ignoring names/notes)
    const numericPairs = Object.entries(ans)
      .filter(([, v]) => isNumeric(v))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v}`)
      .join('|');
    if (numericPairs.length > 20) {
      const list = fingerprintCounts.get(numericPairs) || [];
      list.push(r.id);
      fingerprintCounts.set(numericPairs, list);
    }

    // Unusually fast submission (< 30 seconds for completed surveys with >= 5 fields)
    if (r.status !== 'draft' && r.durationSeconds !== undefined && r.durationSeconds > 0 && r.durationSeconds < 30 && Object.keys(ans).length >= 5) {
      pushIssue({
        responseId: r.id,
        surveyId: r.surveyId,
        ruleType: 'fast_submission',
        severity: 'warning',
        field: 'durationSeconds',
        message: `Unusually fast submission (${r.durationSeconds}s). Verify that field interview was genuinely conducted.`,
        currentValue: `${r.durationSeconds}s`,
      });
    }

    // Missing geographical assignment
    if (!r.geoPath || Object.keys(r.geoPath).length === 0) {
      pushIssue({
        responseId: r.id,
        surveyId: r.surveyId,
        ruleType: 'geo_mismatch',
        severity: 'warning',
        field: 'geoPath',
        message: 'No geographical unit assigned to this survey record.',
        currentValue: 'Unassigned',
      });
    }

    if (ver) {
      for (const q of ver.questions) {
        if (q.type === 'section_heading' || q.type === 'info_text') continue;
        const visible = evaluateCondition(q.condition, ans);
        if (!visible) continue;

        const val = ans[q.variableName];
        const isEmpty =
          val === undefined ||
          val === null ||
          val === '' ||
          (Array.isArray(val) && val.length === 0);

        if (q.required) {
          totalRequiredSlots++;
          if (!isEmpty) {
            filledRequiredSlots++;
          } else if (
            !['household_members', 'livestock_records', 'agricultural_records', 'multiple_observations', 'repeating_group'].includes(q.type)
          ) {
            pushIssue({
              responseId: r.id,
              surveyId: r.surveyId,
              ruleType: 'missing_required',
              severity: r.status === 'draft' ? 'info' : 'error',
              field: q.variableName,
              message: `Missing required field "${q.label}" (${q.variableName}).`,
              currentValue: val ?? 'EMPTY',
            });
          }
        }

        if (!isEmpty && (q.type === 'integer' || q.type === 'decimal')) {
          if (!isNumeric(val)) {
            pushIssue({
              responseId: r.id,
              surveyId: r.surveyId,
              ruleType: 'invalid_number',
              severity: 'error',
              field: q.variableName,
              message: `Invalid numeric value in "${q.label}".`,
              currentValue: val,
            });
          } else {
            const n = Number(val);
            if (q.type === 'integer' && !Number.isInteger(n)) {
              pushIssue({
                responseId: r.id,
                surveyId: r.surveyId,
                ruleType: 'invalid_number',
                severity: 'warning',
                field: q.variableName,
                message: `Expected whole number for "${q.label}".`,
                currentValue: n,
                suggestedValue: Math.round(n),
              });
            }
            if (q.min !== undefined && n < q.min) {
              pushIssue({
                responseId: r.id,
                surveyId: r.surveyId,
                ruleType: 'out_of_range',
                severity: 'warning',
                field: q.variableName,
                message: `Out-of-range value in "${q.label}": ${n} is below minimum ${q.min}.`,
                currentValue: n,
                suggestedValue: q.min,
              });
            }
            if (q.max !== undefined && n > q.max) {
              pushIssue({
                responseId: r.id,
                surveyId: r.surveyId,
                ruleType: 'out_of_range',
                severity: 'warning',
                field: q.variableName,
                message: `Out-of-range value in "${q.label}": ${n} exceeds maximum ${q.max}.`,
                currentValue: n,
              });
            }
          }
        }

        // Heuristic age sanity check for any field named *age*
        if (!isEmpty && /age/i.test(q.variableName) && isNumeric(val) && Number(val) > 120) {
          pushIssue({
            responseId: r.id,
            surveyId: r.surveyId,
            ruleType: 'out_of_range',
            severity: 'error',
            field: q.variableName,
            message: `Implausible age value (${val} years) detected in "${q.label}".`,
            currentValue: val,
          });
        }
      }

      // Custom validation rules (cross-variable consistency checks!)
      for (const rule of ver.validationRules || []) {
        try {
          if (evaluateConsistencyExpression(rule.expression, ans, r.repeatingData)) {
            pushIssue({
              responseId: r.id,
              surveyId: r.surveyId,
              ruleType: 'inconsistent_answer',
              severity: rule.severity,
              field: rule.field,
              message: `${rule.name}: ${rule.message}`,
              currentValue: rule.field ? ans[rule.field] : rule.expression,
            });
          }
        } catch {
          // ignore invalid custom rule syntax
        }
      }
    }

    // Built-in generic livestock consistency check if variables exist
    if (
      String(ans.owns_livestock || '').toLowerCase() === 'no' &&
      isNumeric(ans.total_livestock) &&
      Number(ans.total_livestock) > 0 &&
      !issues.some((x) => x.responseId === r.id && x.ruleType === 'inconsistent_answer' && x.field === 'total_livestock')
    ) {
      pushIssue({
        responseId: r.id,
        surveyId: r.surveyId,
        ruleType: 'inconsistent_answer',
        severity: 'warning',
        field: 'total_livestock',
        message: 'Household reported No livestock but entered total_livestock > 0.',
        currentValue: ans.total_livestock,
        suggestedValue: 0,
      });
    }
  }

  // Flag duplicate respondents
  let duplicateRespondents = 0;
  for (const [respId, ids] of respIdCounts.entries()) {
    if (ids.length > 1) {
      duplicateRespondents += ids.length - 1;
      for (const id of ids) {
        const resp = responses.find((x) => x.id === id);
        if (!resp) continue;
        pushIssue({
          responseId: id,
          surveyId: resp.surveyId,
          ruleType: 'duplicate_respondent',
          severity: 'error',
          field: 'respondentId',
          message: `Duplicate Respondent ID "${respId}" appears ${ids.length} times.`,
          currentValue: respId,
        });
      }
    }
  }

  // Flag duplicate households
  let duplicateHouseholds = 0;
  for (const [hhId, ids] of hhIdCounts.entries()) {
    if (ids.length > 1) {
      duplicateHouseholds += ids.length - 1;
      for (const id of ids) {
        const resp = responses.find((x) => x.id === id);
        if (!resp) continue;
        pushIssue({
          responseId: id,
          surveyId: resp.surveyId,
          ruleType: 'duplicate_household',
          severity: 'warning',
          field: 'householdId',
          message: `Duplicate Household ID "${hhId}" appears ${ids.length} times.`,
          currentValue: hhId,
        });
      }
    }
  }

  // Flag suspicious identical numeric response sets
  for (const [, ids] of fingerprintCounts.entries()) {
    if (ids.length > 1) {
      for (const id of ids) {
        const resp = responses.find((x) => x.id === id);
        if (!resp) continue;
        pushIssue({
          responseId: id,
          surveyId: resp.surveyId,
          ruleType: 'suspicious_repeat',
          severity: 'warning',
          message: `Identical numeric responses found across ${ids.length} records (possible copy-paste entry).`,
        });
      }
    }
  }

  const openIssues = issues.filter((i) => i.status === 'open');
  const errRespIds = new Set(openIssues.filter((i) => i.severity === 'error').map((i) => i.responseId));
  const warnRespIds = new Set(openIssues.filter((i) => i.severity === 'warning').map((i) => i.responseId));
  const allFlagged = new Set([...errRespIds, ...warnRespIds]);

  const completenessScore =
    totalRequiredSlots > 0 ? Math.round((filledRequiredSlots / totalRequiredSlots) * 1000) / 10 : responses.length > 0 ? 100 : 0;

  return {
    totalRecords: responses.length,
    cleanRecords: responses.length - allFlagged.size,
    recordsWithErrors: errRespIds.size,
    recordsWithWarnings: warnRespIds.size,
    duplicateRespondents,
    duplicateHouseholds,
    completenessScore,
    issues,
  };
}
