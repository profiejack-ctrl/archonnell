import { query } from '../../db/connection.js';
let essSchemaReady = null;
export async function ensureEssSchema() {
    if (!essSchemaReady) {
        essSchemaReady = query(`
      CREATE SCHEMA IF NOT EXISTS hrms;

      CREATE TABLE IF NOT EXISTS hrms.employee_documents_201 (
        id BIGSERIAL PRIMARY KEY,
        employee_id UUID NOT NULL REFERENCES hrms.employees(id) ON DELETE CASCADE,
        type_id INT NOT NULL,
        original_filename VARCHAR(255) NOT NULL,
        ext VARCHAR(20) NOT NULL,
        mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
        file_size INT NOT NULL DEFAULT 0,
        file_data_base64 TEXT,
        subtype VARCHAR(120),
        source VARCHAR(20) NOT NULL DEFAULT 'ESS',
        uploaded_by UUID REFERENCES auth_core.users(id) ON DELETE SET NULL,
        uploaded_by_name VARCHAR(255),
        status VARCHAR(50) NOT NULL DEFAULT 'Pending Verification',
        expires_on DATE,
        reviewed_at TIMESTAMP WITH TIME ZONE,
        reviewed_by_name VARCHAR(255),
        reason TEXT,
        remarks TEXT,
        version_no INT NOT NULL DEFAULT 1,
        is_current BOOLEAN NOT NULL DEFAULT TRUE,
        history JSONB NOT NULL DEFAULT '[]'::jsonb,
        uploaded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS hrms.performance_evaluations (
        id BIGSERIAL PRIMARY KEY,
        evaluation_no VARCHAR(60) UNIQUE NOT NULL,
        period_id INT NOT NULL DEFAULT 1,
        period_no VARCHAR(60) NOT NULL DEFAULT 'PER-2026-Q1',
        period_title VARCHAR(255) NOT NULL DEFAULT '2026 Performance Review',
        employee_id UUID NOT NULL REFERENCES hrms.employees(id) ON DELETE CASCADE,
        evaluator_id UUID REFERENCES auth_core.users(id) ON DELETE SET NULL,
        evaluator_name VARCHAR(255) DEFAULT 'HR Manager',
        reviewer_name VARCHAR(255),
        title VARCHAR(255) NOT NULL,
        evaluation_type VARCHAR(80) NOT NULL DEFAULT 'Quarterly',
        status VARCHAR(60) NOT NULL DEFAULT 'Pending Evaluation',
        evaluation_date DATE NOT NULL DEFAULT CURRENT_DATE,
        overall_score NUMERIC(5,2),
        overall_percentage NUMERIC(5,2),
        overall_rating VARCHAR(80),
        self_overall_score NUMERIC(5,2),
        self_overall_rating VARCHAR(80),
        general_comments TEXT,
        strengths TEXT,
        improvements TEXT,
        recommended_training TEXT,
        development_goals TEXT,
        improvement_actions TEXT,
        target_completion_date DATE,
        follow_up_date DATE,
        employee_feedback TEXT,
        employee_achievements TEXT,
        employee_challenges TEXT,
        employee_submitted_at TIMESTAMP WITH TIME ZONE,
        submitted_at TIMESTAMP WITH TIME ZONE,
        reviewed_at TIMESTAMP WITH TIME ZONE,
        approved_at TIMESTAMP WITH TIME ZONE,
        released_at TIMESTAMP WITH TIME ZONE,
        returned_at TIMESTAMP WITH TIME ZONE,
        return_reason TEXT,
        scores JSONB NOT NULL DEFAULT '[]'::jsonb,
        history JSONB NOT NULL DEFAULT '[]'::jsonb,
        is_archived BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS hrms.performance_pips (
        id BIGSERIAL PRIMARY KEY,
        pip_no VARCHAR(60) UNIQUE NOT NULL,
        evaluation_id BIGINT REFERENCES hrms.performance_evaluations(id) ON DELETE SET NULL,
        employee_id UUID NOT NULL REFERENCES hrms.employees(id) ON DELETE CASCADE,
        performance_issues TEXT NOT NULL,
        expected_improvements TEXT NOT NULL,
        action_steps TEXT NOT NULL,
        support_required TEXT,
        start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        target_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '90 days'),
        follow_up_schedule VARCHAR(80) NOT NULL DEFAULT 'Weekly',
        status VARCHAR(50) NOT NULL DEFAULT 'Active',
        progress_notes TEXT,
        final_review_date DATE,
        final_comments TEXT,
        creator_name VARCHAR(255) DEFAULT 'HR Admin',
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );
    `)
            .then(() => undefined)
            .catch((err) => {
            essSchemaReady = null;
            console.warn('[HRMS ESS] Schema check failed:', err?.message || err);
        });
    }
    return essSchemaReady;
}
const DEFAULT_201_CATEGORIES = [
    { id: 1, code: 'PRE_EMP', name: 'Pre-Employment & Onboarding', sort_order: 1 },
    { id: 2, code: 'GOV_IDS', name: 'Government IDs & Statutory Records', sort_order: 2 },
    { id: 3, code: 'EDUCATION', name: 'Education & Certifications', sort_order: 3 },
];
const DEFAULT_201_TYPES = [
    { id: 1, category_id: 1, code: 'RESUME', name: 'Updated Resume / CV', description: 'Latest curriculum vitae or resume', requirement: 'Required', allow_multiple: false, has_expiry: false, subtype_options: null, sort_order: 1 },
    { id: 2, category_id: 1, code: 'NBI', name: 'NBI / Police Clearance', description: 'Valid NBI or Police Clearance', requirement: 'Required', allow_multiple: false, has_expiry: true, subtype_options: ['NBI Clearance', 'Police Clearance'], sort_order: 2 },
    { id: 3, category_id: 1, code: 'MED_CERT', name: 'Medical Certificate / Fit-to-Work', description: 'Pre-employment or annual medical exam result', requirement: 'Required', allow_multiple: false, has_expiry: true, subtype_options: null, sort_order: 3 },
    { id: 4, category_id: 2, code: 'GOV_ID', name: 'Valid Government ID', description: 'Passport, Driver License, PhilSys, UMID, or PRC ID', requirement: 'Required', allow_multiple: true, has_expiry: true, subtype_options: ['PhilSys ID', 'Passport', "Driver's License", 'UMID', 'PRC ID'], sort_order: 4 },
    { id: 5, category_id: 2, code: 'SSS_PH_PI', name: 'SSS / PhilHealth / Pag-IBIG / TIN', description: 'Statutory membership proofs or BIR 1902/2316', requirement: 'Required', allow_multiple: true, has_expiry: false, subtype_options: ['SSS', 'PhilHealth', 'Pag-IBIG', 'TIN / BIR 2316'], sort_order: 5 },
    { id: 6, category_id: 3, code: 'DIPLOMA', name: 'Diploma / Transcript of Records', description: 'School diploma or TOR', requirement: 'Optional', allow_multiple: true, has_expiry: false, subtype_options: ['Diploma', 'TOR', 'Training Certificate'], sort_order: 6 },
];
async function findEmployeeForUser(user) {
    if (!user?.id)
        return null;
    const res = await query(`SELECT e.*, d.name AS department_name, p.title AS position_title
     FROM hrms.employees e
     LEFT JOIN hrms.departments d ON d.id = e.department_id
     LEFT JOIN hrms.positions p ON p.id = e.position_id
     WHERE e.user_id = $1 OR LOWER(e.email) = LOWER($2)
     ORDER BY (e.user_id = $1) DESC
     LIMIT 1`, [user.id, user.email || '']);
    return res.rows[0] || null;
}
function isoDate(v) {
    if (!v)
        return '';
    const d = v instanceof Date ? v : new Date(v);
    return Number.isNaN(d.getTime()) ? String(v).slice(0, 10) : d.toISOString().slice(0, 10);
}
function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}
/** Parses multipart/form-data preserving raw Buffer for uploaded files. */
async function parseMultipartWithFile(req) {
    const contentType = req.headers['content-type'] || '';
    const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
    if (!contentType.toLowerCase().startsWith('multipart/form-data') || !boundaryMatch) {
        const fields = {};
        if (req.body && typeof req.body === 'object') {
            for (const [k, v] of Object.entries(req.body))
                fields[k] = String(v ?? '');
        }
        return { fields };
    }
    const boundaryStr = `--${(boundaryMatch[1] || boundaryMatch[2]).trim()}`;
    const chunks = [];
    for await (const chunk of req)
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks);
    const boundaryBuf = Buffer.from(boundaryStr, 'latin1');
    const fields = {};
    let file;
    let start = raw.indexOf(boundaryBuf);
    while (start !== -1) {
        start += boundaryBuf.length;
        if (raw.subarray(start, start + 2).toString('latin1') === '--')
            break;
        if (raw.subarray(start, start + 2).toString('latin1') === '\r\n')
            start += 2;
        const next = raw.indexOf(boundaryBuf, start);
        if (next === -1)
            break;
        let partEnd = next;
        if (raw.subarray(partEnd - 2, partEnd).toString('latin1') === '\r\n')
            partEnd -= 2;
        const part = raw.subarray(start, partEnd);
        const headerEnd = part.indexOf(Buffer.from('\r\n\r\n', 'latin1'));
        if (headerEnd !== -1) {
            const headersText = part.subarray(0, headerEnd).toString('utf8');
            const content = part.subarray(headerEnd + 4);
            const nameMatch = headersText.match(/content-disposition:[^\r\n]*\bname="([^"]+)"/i);
            const fileMatch = headersText.match(/content-disposition:[^\r\n]*\bfilename="([^"]*)"/i);
            const typeMatch = headersText.match(/content-type:\s*([^\r\n]+)/i);
            if (fileMatch && fileMatch[1]) {
                file = {
                    filename: fileMatch[1],
                    contentType: (typeMatch?.[1] || 'application/octet-stream').trim(),
                    buffer: content,
                };
            }
            else if (nameMatch) {
                fields[nameMatch[1]] = content.toString('utf8');
            }
        }
        start = next;
    }
    return { fields, file };
}
function mapDocRow(row) {
    return {
        id: Number(row.id),
        employee_id: 1,
        type_id: Number(row.type_id),
        original_filename: row.original_filename,
        ext: row.ext,
        file_size: Number(row.file_size || 0),
        subtype: row.subtype || null,
        source: row.source || 'ESS',
        uploaded_at: row.uploaded_at ? new Date(row.uploaded_at).toISOString() : new Date().toISOString(),
        uploaded_by_name: row.uploaded_by_name || null,
        status: row.status || 'Pending Verification',
        expires_on: row.expires_on ? isoDate(row.expires_on) : null,
        reviewed_at: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
        reviewed_by_name: row.reviewed_by_name || null,
        reason: row.reason || null,
        remarks: row.remarks || null,
        version_no: Number(row.version_no || 1),
        is_current: Boolean(row.is_current),
        employment_contract_id: null,
        history: Array.isArray(row.history) ? row.history : [],
    };
}
function ratingLabelFromScore(score) {
    if (score >= 4.5)
        return 'Outstanding';
    if (score >= 3.5)
        return 'Exceeds Expectations';
    if (score >= 2.5)
        return 'Meets Expectations';
    if (score >= 1.5)
        return 'Needs Improvement';
    return 'Unsatisfactory';
}
function mapPayslipListItem(ps, index) {
    const basic = num(ps.basic_pay);
    const gross = num(ps.gross_pay);
    const deductions = num(ps.total_deductions);
    const net = num(ps.net_pay);
    const sss = num(ps.sss_deduction);
    const philhealth = num(ps.philhealth_deduction);
    const pagibig = num(ps.pagibig_deduction);
    const tax = num(ps.tax_deduction);
    const start = isoDate(ps.period_from);
    const end = isoDate(ps.period_to);
    const payDate = isoDate(ps.pay_date || ps.period_to);
    return {
        id: Number(ps.legacy_id || index + 1),
        payslip_no: `PS-${payDate.slice(0, 4) || '2026'}-${String(ps.legacy_id || index + 1).padStart(4, '0')}`,
        payroll_period_id: Number(ps.legacy_id || index + 1),
        period_no: `PP-${start.replace(/-/g, '')}`,
        period_name: `${start} to ${end}`,
        period_start: start,
        period_end: end,
        pay_date: payDate,
        pay_frequency: 'Semi-Monthly',
        basic_pay: basic,
        gross_pay: gross,
        total_deductions: deductions,
        net_pay: net,
        taxable_compensation: Math.max(0, gross - sss - philhealth - pagibig),
        withholding_tax: tax,
        sss_ee: sss,
        philhealth_ee: philhealth,
        pagibig_ee: pagibig,
        status: 'Released',
        released_at: ps.created_at ? new Date(ps.created_at).toISOString() : null,
        period_notes: null,
        payroll_notes: null,
    };
}
function buildPayslipDetail(ps, lines, emp, index) {
    const item = mapPayslipListItem(ps, index);
    const monthlySalary = num(emp.salary || item.basic_pay * 2);
    const dailyRate = monthlySalary > 0 ? +(monthlySalary / 22).toFixed(2) : 0;
    const hourlyRate = dailyRate > 0 ? +(dailyRate / 8).toFixed(2) : 0;
    const earnings = [];
    const deductions = [];
    lines.forEach((line, idx) => {
        const mapped = {
            id: idx + 1,
            category: line.line_type === 'deduction' ? 'Deduction' : 'Earning',
            item_name: line.description || line.code || 'Item',
            rate: null,
            quantity: null,
            unit: null,
            amount: num(line.amount),
            employer_share: 0,
            is_taxable: Boolean(line.is_taxable ?? true),
            details: line.code || null,
        };
        if (String(line.line_type).toLowerCase() === 'deduction')
            deductions.push(mapped);
        else
            earnings.push(mapped);
    });
    if (earnings.length === 0 && item.basic_pay > 0) {
        earnings.push({ id: 1, category: 'Basic Pay', item_name: 'Basic Salary', rate: null, quantity: null, unit: null, amount: item.basic_pay, employer_share: 0, is_taxable: true, details: null });
        if (num(ps.overtime_pay) > 0)
            earnings.push({ id: 2, category: 'Overtime', item_name: 'Overtime Pay', rate: null, quantity: null, unit: null, amount: num(ps.overtime_pay), employer_share: 0, is_taxable: true, details: null });
        if (num(ps.allowances) > 0)
            earnings.push({ id: 3, category: 'Allowance', item_name: 'Allowances', rate: null, quantity: null, unit: null, amount: num(ps.allowances), employer_share: 0, is_taxable: false, details: null });
    }
    if (deductions.length === 0) {
        if (item.sss_ee > 0)
            deductions.push({ id: 101, category: 'Government', item_name: 'SSS Contribution', rate: null, quantity: null, unit: null, amount: item.sss_ee, employer_share: 0, is_taxable: false, details: null });
        if (item.philhealth_ee > 0)
            deductions.push({ id: 102, category: 'Government', item_name: 'PhilHealth Contribution', rate: null, quantity: null, unit: null, amount: item.philhealth_ee, employer_share: 0, is_taxable: false, details: null });
        if (item.pagibig_ee > 0)
            deductions.push({ id: 103, category: 'Government', item_name: 'Pag-IBIG Contribution', rate: null, quantity: null, unit: null, amount: item.pagibig_ee, employer_share: 0, is_taxable: false, details: null });
        if (item.withholding_tax > 0)
            deductions.push({ id: 104, category: 'Tax', item_name: 'Withholding Tax', rate: null, quantity: null, unit: null, amount: item.withholding_tax, employer_share: 0, is_taxable: false, details: null });
    }
    return {
        company: {
            name: 'Archon Nell Incorporated',
            trade_name: 'Archon Nell Incorporated',
            address: 'Plant 2, #1024 Industrial Park, Felix Ave., Brgy. Sto. Domingo, Cainta, 1900 Rizal',
            tin: '000-000-000-000',
            contact: '+632 8682 6053',
        },
        employee: {
            id: 1,
            employee_no: emp.employee_no || 'EMP-0001',
            full_name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.email || 'Employee',
            department: emp.department_name || 'Unassigned',
            position: emp.position_title || 'Staff',
            employment_status: emp.status || 'Active',
            contract_type: emp.contract_type || 'Full-Time',
            date_hired: isoDate(emp.hire_date),
            tin: emp.tin || null,
            sss_no: emp.sss_no || null,
            philhealth_no: emp.philhealth_no || null,
            pagibig_no: emp.pagibig_no || null,
            bank_name: emp.bank_name || 'Payroll Account',
            bank_account_no: emp.bank_account_no || null,
        },
        payroll: {
            id: item.id,
            payslip_no: item.payslip_no,
            payroll_period_id: item.payroll_period_id,
            period_no: item.period_no,
            period_name: item.period_name,
            period_start: item.period_start,
            period_end: item.period_end,
            pay_date: item.pay_date,
            pay_frequency: item.pay_frequency,
            status: item.status,
            released_at: item.released_at,
            payroll_notes: item.payroll_notes,
            period_notes: item.period_notes,
            monthly_basic_salary: monthlySalary,
            daily_rate: dailyRate,
            hourly_rate: hourlyRate,
            days_worked: num(ps.days_worked || 11),
            days_absent: num(ps.days_absent || 0),
            minutes_late: num(ps.minutes_late || 0),
            minutes_undertime: num(ps.minutes_undertime || 0),
            basic_pay: item.basic_pay,
            overtime_pay: num(ps.overtime_pay),
            night_diff_pay: 0,
            holiday_pay: 0,
            rest_day_pay: 0,
            allowances_taxable: 0,
            allowances_nontaxable: num(ps.allowances),
            bonuses_incentives: 0,
            adjustments_pay: 0,
            other_earnings: 0,
            gross_pay: item.gross_pay,
            total_deductions: item.total_deductions,
            net_pay: item.net_pay,
            government_contributions: {
                sss_ee: item.sss_ee,
                sss_er: 0,
                philhealth_ee: item.philhealth_ee,
                philhealth_er: 0,
                pagibig_ee: item.pagibig_ee,
                pagibig_er: 0,
                total_ee: +(item.sss_ee + item.philhealth_ee + item.pagibig_ee).toFixed(2),
                total_er: 0,
            },
            tax: {
                taxable_compensation: item.taxable_compensation,
                nontaxable_compensation: num(ps.allowances),
                bracket_label: 'TRAIN Law Standard',
                withholding_tax: item.withholding_tax,
                ytd_taxable: item.taxable_compensation,
                ytd_withholding_tax: item.withholding_tax,
            },
            ytd: {
                gross: item.gross_pay,
                taxable: item.taxable_compensation,
                withholding_tax: item.withholding_tax,
                net: item.net_pay,
            },
        },
        earnings,
        deductions,
    };
}
/**
 * Handles ESS bridge actions. Returns true if handled, false if not an ESS action.
 */
export async function handleEssBridgeAction(action, req, res, currentUser, body) {
    const ESS_ACTIONS = new Set([
        'page_my_documents',
        'doc201_submit',
        'my_payslips',
        'my_payslip_detail',
        'my_payslip_compare',
        'performance_my_data',
        'performance_evaluation_detail',
        'performance_my_self_assessment',
    ]);
    if (!ESS_ACTIONS.has(action))
        return false;
    if (!currentUser) {
        res.status(401).json({ success: false, message: 'Authentication required.' });
        return true;
    }
    await ensureEssSchema();
    const emp = await findEmployeeForUser(currentUser);
    switch (action) {
        case 'page_my_documents': {
            if (!emp) {
                res.json({
                    success: true,
                    employee: null,
                    categories: [],
                    summary: { required: 0, complete: 0, missing: 0, pending: 0, verified: 0, rejected: 0, correction: 0, expired: 0 },
                    contracts: [],
                    max_upload_mb: 10,
                });
                return true;
            }
            const docsRes = await query(`SELECT id, employee_id, type_id, original_filename, ext, file_size, subtype, source,
                uploaded_by_name, status, expires_on, reviewed_at, reviewed_by_name, reason, remarks,
                version_no, is_current, history, uploaded_at
         FROM hrms.employee_documents_201
         WHERE employee_id = $1
         ORDER BY uploaded_at DESC`, [emp.id]);
            const allDocs = docsRes.rows.map(mapDocRow);
            const summary = { required: 0, complete: 0, missing: 0, pending: 0, verified: 0, rejected: 0, correction: 0, expired: 0 };
            const categories = DEFAULT_201_CATEGORIES.map((cat) => {
                const items = DEFAULT_201_TYPES.filter((t) => t.category_id === cat.id).map((t) => {
                    const versions = allDocs.filter((d) => d.type_id === t.id);
                    const current = versions.filter((d) => d.is_current);
                    const latest = current[0] || null;
                    const status = latest ? latest.status : (t.requirement === 'Required' ? 'Missing' : 'Not Submitted');
                    if (t.requirement === 'Required') {
                        summary.required++;
                        if (status === 'Verified')
                            summary.complete++;
                        if (status === 'Missing')
                            summary.missing++;
                    }
                    if (status === 'Pending Verification')
                        summary.pending++;
                    else if (status === 'Verified')
                        summary.verified++;
                    else if (status === 'Rejected')
                        summary.rejected++;
                    else if (status === 'Correction Required')
                        summary.correction++;
                    else if (status === 'Expired')
                        summary.expired++;
                    return {
                        type: {
                            ...t,
                            applies_to_contract: null,
                            applies_when: 'Always',
                            employee_visible: true,
                            employee_can_upload: true,
                            access_permission: null,
                            expiry_reminder_days: 30,
                            is_active: true,
                        },
                        applies: true,
                        requirement: t.requirement,
                        status,
                        documents: current,
                        versions,
                        can_upload: true,
                    };
                });
                return { id: cat.id, name: cat.name, items };
            });
            res.json({
                success: true,
                employee: {
                    employee_no: emp.employee_no || 'EMP-0001',
                    full_name: `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || currentUser.full_name || currentUser.email,
                    position: emp.position_title || 'Employee',
                    department: emp.department_name || 'Unassigned',
                },
                categories,
                summary,
                contracts: [],
                max_upload_mb: 10,
            });
            return true;
        }
        case 'doc201_submit': {
            if (!emp) {
                res.status(400).json({ success: false, message: 'No employee profile is linked to your account.' });
                return true;
            }
            const parsed = body.__file ? { fields: {}, file: body.__file } : await parseMultipartWithFile(req);
            const fields = { ...body, ...parsed.fields };
            const typeId = Number(fields.type_id || 0);
            const docType = DEFAULT_201_TYPES.find((t) => t.id === typeId);
            if (!docType) {
                res.status(400).json({ success: false, message: 'Invalid document type.' });
                return true;
            }
            if (!parsed.file || !parsed.file.buffer.length) {
                res.status(400).json({ success: false, message: 'Please attach a PDF, JPG, or PNG file.' });
                return true;
            }
            if (parsed.file.buffer.length > 10 * 1024 * 1024) {
                res.status(400).json({ success: false, message: 'The file exceeds the 10 MB maximum size.' });
                return true;
            }
            const ext = (parsed.file.filename.split('.').pop() || 'pdf').toLowerCase();
            if (!['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) {
                res.status(400).json({ success: false, message: 'Only PDF, JPG, and PNG files are allowed.' });
                return true;
            }
            const prevRes = await query(`SELECT COALESCE(MAX(version_no), 0)::int AS max_ver FROM hrms.employee_documents_201 WHERE employee_id = $1 AND type_id = $2`, [emp.id, typeId]);
            const nextVer = Number(prevRes.rows[0]?.max_ver || 0) + 1;
            if (!docType.allow_multiple) {
                await query(`UPDATE hrms.employee_documents_201 SET is_current = FALSE WHERE employee_id = $1 AND type_id = $2 AND is_current = TRUE`, [emp.id, typeId]);
            }
            const uploaderName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || currentUser.full_name || currentUser.email;
            const history = [{ action: nextVer > 1 ? 'Resubmitted' : 'Submitted', reason: fields.remarks || null, at: new Date().toISOString(), by: uploaderName }];
            const inserted = await query(`INSERT INTO hrms.employee_documents_201
           (employee_id, type_id, original_filename, ext, mime_type, file_size, file_data_base64, subtype, source, uploaded_by, uploaded_by_name, status, expires_on, remarks, version_no, is_current, history)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ESS',$9,$10,'Pending Verification',$11,$12,$13,TRUE,$14::jsonb)
         RETURNING id, employee_id, type_id, original_filename, ext, file_size, subtype, source, uploaded_by_name, status, expires_on, reviewed_at, reviewed_by_name, reason, remarks, version_no, is_current, history, uploaded_at`, [
                emp.id,
                typeId,
                parsed.file.filename,
                ext,
                parsed.file.contentType,
                parsed.file.buffer.length,
                parsed.file.buffer.toString('base64'),
                fields.subtype || null,
                currentUser.id,
                uploaderName,
                fields.expires_on || null,
                fields.remarks || null,
                nextVer,
                JSON.stringify(history),
            ]);
            res.json({ success: true, message: 'Document submitted for HR verification.', document: mapDocRow(inserted.rows[0]) });
            return true;
        }
        case 'my_payslips': {
            if (!emp) {
                res.json({ success: true, data: [] });
                return true;
            }
            const year = Number(req.query.year || body.year || 0);
            const month = Number(req.query.month || body.month || 0);
            try {
                const psRes = await query(`WITH numbered AS (
             SELECT ps.*, pr.period_from, pr.period_to, pr.pay_date, pr.status AS run_status,
                    ROW_NUMBER() OVER (ORDER BY pr.pay_date DESC, ps.created_at DESC)::int AS legacy_id
             FROM payroll.payslips ps
             JOIN payroll.payroll_runs pr ON pr.id = ps.payroll_run_id
             WHERE ps.employee_id = $1 AND pr.status IN ('funded', 'paid', 'closed', 'approved', 'released')
           )
           SELECT * FROM numbered ORDER BY pay_date DESC`, [emp.id]);
                let items = psRes.rows.map((row, i) => mapPayslipListItem(row, i));
                if (year)
                    items = items.filter((p) => Number(p.pay_date.slice(0, 4)) === year);
                if (month)
                    items = items.filter((p) => Number(p.pay_date.slice(5, 7)) === month);
                res.json({ success: true, data: items });
            }
            catch (err) {
                console.warn('[HRMS ESS] my_payslips query warning:', err?.message || err);
                res.json({ success: true, data: [] });
            }
            return true;
        }
        case 'my_payslip_detail': {
            if (!emp) {
                res.status(404).json({ success: false, message: 'No employee profile linked to your account.' });
                return true;
            }
            const id = Number(req.query.id || body.id || 0);
            const psRes = await query(`WITH numbered AS (
           SELECT ps.*, pr.period_from, pr.period_to, pr.pay_date, pr.status AS run_status,
                  ROW_NUMBER() OVER (ORDER BY pr.pay_date DESC, ps.created_at DESC)::int AS legacy_id
           FROM payroll.payslips ps
           JOIN payroll.payroll_runs pr ON pr.id = ps.payroll_run_id
           WHERE ps.employee_id = $1 AND pr.status IN ('funded', 'paid', 'closed', 'approved', 'released')
         )
         SELECT * FROM numbered WHERE legacy_id = $2 LIMIT 1`, [emp.id, id]);
            if (!psRes.rows[0]) {
                res.status(404).json({ success: false, message: 'Payslip not found.' });
                return true;
            }
            const ps = psRes.rows[0];
            const linesRes = await query(`SELECT * FROM payroll.payslip_lines WHERE payslip_id = $1 ORDER BY line_type ASC, amount DESC`, [ps.id]);
            res.json({ success: true, payslip: buildPayslipDetail(ps, linesRes.rows, emp, id - 1) });
            return true;
        }
        case 'my_payslip_compare': {
            if (!emp) {
                res.status(404).json({ success: false, message: 'No employee profile linked to your account.' });
                return true;
            }
            const id1 = Number(req.query.id1 || body.id1 || 0);
            const id2 = Number(req.query.id2 || body.id2 || 0);
            const psRes = await query(`WITH numbered AS (
           SELECT ps.*, pr.period_from, pr.period_to, pr.pay_date, pr.status AS run_status,
                  ROW_NUMBER() OVER (ORDER BY pr.pay_date DESC, ps.created_at DESC)::int AS legacy_id
           FROM payroll.payslips ps
           JOIN payroll.payroll_runs pr ON pr.id = ps.payroll_run_id
           WHERE ps.employee_id = $1 AND pr.status IN ('funded', 'paid', 'closed', 'approved', 'released')
         )
         SELECT * FROM numbered WHERE legacy_id IN ($2, $3)`, [emp.id, id1, id2]);
            const rowA = psRes.rows.find((r) => Number(r.legacy_id) === id1);
            const rowB = psRes.rows.find((r) => Number(r.legacy_id) === id2);
            if (!rowA || !rowB) {
                res.status(404).json({ success: false, message: 'Selected payslips were not found.' });
                return true;
            }
            const detA = buildPayslipDetail(rowA, [], emp, id1 - 1);
            const detB = buildPayslipDetail(rowB, [], emp, id2 - 1);
            const metric = (a, b) => ({
                period_a: a,
                period_b: b,
                diff: +(b - a).toFixed(2),
                pct: a !== 0 ? +(((b - a) / a) * 100).toFixed(2) : 0,
            });
            res.json({
                success: true,
                comparison: {
                    employee: detA.employee,
                    period_a: { id: detA.payroll.id, payslip_no: detA.payroll.payslip_no, period_name: detA.payroll.period_name, pay_date: detA.payroll.pay_date },
                    period_b: { id: detB.payroll.id, payslip_no: detB.payroll.payslip_no, period_name: detB.payroll.period_name, pay_date: detB.payroll.pay_date },
                    comparison: {
                        basic_pay: metric(detA.payroll.basic_pay, detB.payroll.basic_pay),
                        gross_pay: metric(detA.payroll.gross_pay, detB.payroll.gross_pay),
                        total_deductions: metric(detA.payroll.total_deductions, detB.payroll.total_deductions),
                        net_pay: metric(detA.payroll.net_pay, detB.payroll.net_pay),
                        withholding_tax: metric(detA.payroll.tax.withholding_tax, detB.payroll.tax.withholding_tax),
                    },
                },
            });
            return true;
        }
        case 'performance_my_data': {
            if (!emp) {
                res.json({
                    success: true,
                    data: { employee: null, employee_id: null, released_evaluations: [], pending_self_assessments: [], active_pips: [] },
                });
                return true;
            }
            const [evalsRes, pipsRes] = await Promise.all([
                query(`SELECT * FROM hrms.performance_evaluations WHERE employee_id = $1 AND is_archived = FALSE ORDER BY evaluation_date DESC, id DESC`, [emp.id]),
                query(`SELECT * FROM hrms.performance_pips WHERE employee_id = $1 ORDER BY created_at DESC`, [emp.id]),
            ]);
            const empName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.email;
            const mapEval = (ev) => ({
                ...ev,
                id: Number(ev.id),
                period_id: Number(ev.period_id || 1),
                employee_id: 1,
                evaluator_id: 1,
                reviewer_id: null,
                evaluation_date: isoDate(ev.evaluation_date),
                overall_score: ev.overall_score !== null ? num(ev.overall_score) : null,
                overall_percentage: ev.overall_percentage !== null ? num(ev.overall_percentage) : null,
                self_overall_score: ev.self_overall_score !== null ? num(ev.self_overall_score) : null,
                employee_name: empName,
                employee_no: emp.employee_no || 'EMP-0001',
                department: emp.department_name || 'Unassigned',
                position: emp.position_title || 'Staff',
                employment_status: emp.status || 'Active',
                evaluator_full_name: ev.evaluator_name || 'HR Manager',
                scores: Array.isArray(ev.scores) ? ev.scores : [],
                history: Array.isArray(ev.history) ? ev.history : [],
            });
            const mapped = evalsRes.rows.map(mapEval);
            const released = mapped.filter((e) => e.status === 'Released');
            const pendingSelf = mapped.filter((e) => !e.employee_submitted_at && ['Not Started', 'Pending Evaluation', 'In Progress'].includes(e.status));
            const activePips = pipsRes.rows.map((p) => ({
                ...p,
                id: Number(p.id),
                evaluation_id: p.evaluation_id ? Number(p.evaluation_id) : null,
                employee_id: 1,
                start_date: isoDate(p.start_date),
                target_date: isoDate(p.target_date),
                final_review_date: p.final_review_date ? isoDate(p.final_review_date) : null,
                employee_name: empName,
                employee_no: emp.employee_no || 'EMP-0001',
                department: emp.department_name || 'Unassigned',
                position: emp.position_title || 'Staff',
            }));
            res.json({
                success: true,
                data: {
                    employee: {
                        employee_id: 1,
                        employee_no: emp.employee_no || 'EMP-0001',
                        full_name: empName,
                        department: emp.department_name || 'Unassigned',
                        position: emp.position_title || 'Staff',
                        employment_status: emp.status || 'Active',
                        date_hired: isoDate(emp.hire_date),
                    },
                    employee_id: 1,
                    released_evaluations: released,
                    pending_self_assessments: pendingSelf,
                    active_pips: activePips,
                },
            });
            return true;
        }
        case 'performance_evaluation_detail': {
            const id = Number(req.query.id || body.id || 0);
            const evRes = await query(`SELECT * FROM hrms.performance_evaluations WHERE id = $1 LIMIT 1`, [id]);
            if (!evRes.rows[0]) {
                res.status(404).json({ success: false, message: 'Evaluation not found.' });
                return true;
            }
            const ev = evRes.rows[0];
            const pipRes = await query(`SELECT * FROM hrms.performance_pips WHERE evaluation_id = $1 LIMIT 1`, [ev.id]);
            res.json({
                success: true,
                evaluation: {
                    ...ev,
                    id: Number(ev.id),
                    evaluation_date: isoDate(ev.evaluation_date),
                    overall_score: ev.overall_score !== null ? num(ev.overall_score) : null,
                    overall_percentage: ev.overall_percentage !== null ? num(ev.overall_percentage) : null,
                    self_overall_score: ev.self_overall_score !== null ? num(ev.self_overall_score) : null,
                    scores: Array.isArray(ev.scores) ? ev.scores : [],
                    history: Array.isArray(ev.history) ? ev.history : [],
                    pip: pipRes.rows[0] || null,
                },
            });
            return true;
        }
        case 'performance_my_self_assessment': {
            if (!emp) {
                res.status(400).json({ success: false, message: 'No employee profile linked to your account.' });
                return true;
            }
            const evaluationId = Number(body.evaluation_id || 0);
            const evRes = await query(`SELECT * FROM hrms.performance_evaluations WHERE id = $1 AND employee_id = $2 LIMIT 1`, [evaluationId, emp.id]);
            if (!evRes.rows[0]) {
                res.status(404).json({ success: false, message: 'Evaluation not found.' });
                return true;
            }
            const ev = evRes.rows[0];
            let submittedScores = [];
            try {
                submittedScores = JSON.parse(String(body.scores || '[]'));
            }
            catch {
                submittedScores = [];
            }
            const existingScores = Array.isArray(ev.scores) ? ev.scores : [];
            const updatedScores = existingScores.map((s) => {
                const match = submittedScores.find((sub) => Number(sub.criterion_id) === Number(s.criterion_id));
                return match ? { ...s, self_rating: num(match.self_rating), self_comments: match.self_comments || '' } : s;
            });
            const ratings = submittedScores.map((s) => num(s.self_rating)).filter((r) => r > 0);
            const selfAvg = ratings.length ? +(ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2) : null;
            const selfRating = selfAvg ? ratingLabelFromScore(selfAvg) : null;
            const updated = await query(`UPDATE hrms.performance_evaluations
         SET scores = $1::jsonb,
             self_overall_score = $2,
             self_overall_rating = $3,
             employee_achievements = $4,
             employee_challenges = $5,
             employee_feedback = $6,
             employee_submitted_at = NOW(),
             updated_at = NOW()
         WHERE id = $7
         RETURNING *`, [
                JSON.stringify(updatedScores),
                selfAvg,
                selfRating,
                String(body.achievements || ''),
                String(body.challenges || ''),
                String(body.feedback || ''),
                evaluationId,
            ]);
            res.json({ success: true, message: 'Self-assessment submitted.', evaluation: updated.rows[0] });
            return true;
        }
        default:
            return false;
    }
}
/** Direct file download/view endpoint for 201 documents: GET /api/v1/hrms/documents/:id */
export async function downloadDocument201(req, res) {
    try {
        await ensureEssSchema();
        const id = Number(req.params.id || req.query.id || 0);
        if (!id)
            return res.status(400).json({ success: false, message: 'Invalid document ID.' });
        const result = await query(`SELECT original_filename, mime_type, file_data_base64 FROM hrms.employee_documents_201 WHERE id = $1 LIMIT 1`, [id]);
        const row = result.rows[0];
        if (!row || !row.file_data_base64) {
            return res.status(404).json({ success: false, message: 'Document file not found.' });
        }
        const buf = Buffer.from(row.file_data_base64, 'base64');
        const disposition = req.query.download === '1' ? 'attachment' : 'inline';
        res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
        res.setHeader('Content-Disposition', `${disposition}; filename="${String(row.original_filename).replace(/"/g, '')}"`);
        return res.send(buf);
    }
    catch (err) {
        return res.status(500).json({ success: false, message: err?.message || 'Failed to read document.' });
    }
}
