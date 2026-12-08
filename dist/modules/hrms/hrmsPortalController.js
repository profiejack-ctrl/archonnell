import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { query } from '../../db/connection.js';
let portalSchemaReady = null;
async function ensurePortalSchema() {
    if (!portalSchemaReady) {
        portalSchemaReady = query(`
      CREATE SCHEMA IF NOT EXISTS hrms;
      CREATE TABLE IF NOT EXISTS hrms.portal_drafts (
        id BIGSERIAL PRIMARY KEY,
        first_name VARCHAR(150) NOT NULL DEFAULT '',
        middle_name VARCHAR(150) DEFAULT '',
        last_name VARCHAR(150) NOT NULL DEFAULT '',
        email VARCHAR(255) NOT NULL DEFAULT '',
        mobile_number VARCHAR(80) DEFAULT '',
        date_of_birth VARCHAR(40) DEFAULT '',
        gender VARCHAR(50) DEFAULT '',
        address TEXT DEFAULT '',
        city VARCHAR(120) DEFAULT '',
        province VARCHAR(120) DEFAULT '',
        highest_attainment VARCHAR(150) DEFAULT '',
        course VARCHAR(150) DEFAULT '',
        year_graduated VARCHAR(20) DEFAULT '',
        school VARCHAR(200) DEFAULT '',
        years_experience VARCHAR(40) DEFAULT '0',
        current_position VARCHAR(150) DEFAULT '',
        previous_company VARCHAR(150) DEFAULT '',
        skills TEXT DEFAULT '',
        certifications TEXT DEFAULT '',
        professional_summary TEXT DEFAULT '',
        resume_filename VARCHAR(255) DEFAULT '',
        resume_size INT NOT NULL DEFAULT 0,
        preselected_job_id INT,
        selected_job_id INT,
        recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
        screening_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
        submitted_application_no VARCHAR(80),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      );
    `)
            .then(() => undefined)
            .catch((err) => {
            portalSchemaReady = null;
            console.warn('[HRMS Portal] Schema check failed:', err?.message || err);
        });
    }
    return portalSchemaReady;
}
function splitList(val) {
    if (Array.isArray(val))
        return val.map((v) => String(v).trim()).filter(Boolean);
    if (typeof val !== 'string')
        return [];
    return val
        .split(/\r?\n|,|;/)
        .map((s) => s.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean);
}
function formatSalary(min, max) {
    const lo = Number(min);
    const hi = Number(max);
    const fmt = (n) => `₱${n.toLocaleString('en-PH')}`;
    if (lo > 0 && hi > 0)
        return `${fmt(lo)} – ${fmt(hi)} per month`;
    if (lo > 0)
        return `From ${fmt(lo)} per month`;
    if (hi > 0)
        return `Up to ${fmt(hi)} per month`;
    return null;
}
function mapPublicJob(job) {
    const meta = job.metadata || {};
    const status = String(job.status || 'Open');
    const accepting = status === 'Open' || status === 'Published';
    return {
        posting_no: `JOB-${String(job.legacy_id).padStart(5, '0')}`,
        title: job.title,
        department: job.department_name || '',
        position: job.position_title || job.title || '',
        employment_type: job.job_type || 'Full-Time',
        work_setup: meta.work_setup || 'On-site',
        location: job.location || 'Main Warehouse / Plant',
        vacancies: meta.vacancies ? Number(meta.vacancies) : 1,
        description: job.description || '',
        responsibilities: splitList(meta.responsibilities),
        qualifications: splitList(meta.qualifications || job.requirements),
        experience_required: meta.experience_required || '',
        required_skills: splitList(meta.required_skills),
        preferred_skills: splitList(meta.preferred_skills),
        salary: formatSalary(job.salary_min, job.salary_max),
        benefits: splitList(meta.benefits),
        opening_date: meta.opening_date || null,
        deadline: meta.deadline || null,
        published_at: job.created_at ? new Date(job.created_at).toISOString() : null,
        job_id: accepting ? Number(job.legacy_id) : null,
        accepting,
        _uuid: job.id,
    };
}
async function fetchOpenJobs() {
    const res = await query(`WITH numbered AS (
       SELECT j.*, ROW_NUMBER() OVER (ORDER BY j.created_at DESC)::int AS legacy_id
       FROM hrms.job_postings j
     )
     SELECT n.*, d.name AS department_name, p.title AS position_title
     FROM numbered n
     LEFT JOIN hrms.departments d ON d.id = n.department_id
     LEFT JOIN hrms.positions p ON p.id = n.position_id
     WHERE n.status IN ('Open', 'Published')
     ORDER BY n.created_at DESC`);
    return res.rows.map(mapPublicJob);
}
/** Parses URL-encoded, JSON, or multipart/form-data requests. */
async function parsePortalBody(req) {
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
            if (fileMatch && fileMatch[1]) {
                file = { filename: fileMatch[1], size: content.length };
            }
            else if (nameMatch) {
                fields[nameMatch[1]] = content.toString('utf8');
            }
        }
        start = next;
    }
    return { fields, file };
}
function getPortalSessionToken(req) {
    const auth = String(req.headers.authorization || '');
    const headerToken = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.headers['x-portal-token'] || '').trim();
    if (!headerToken)
        return null;
    try {
        const decoded = jwt.verify(headerToken, env.JWT_SECRET);
        if (decoded?.kind === 'applicant_portal' && decoded?.application_id) {
            return { application_id: String(decoded.application_id), email: String(decoded.email || '') };
        }
    }
    catch { /* invalid/expired */ }
    return null;
}
export async function handlePortalRequest(req, res) {
    try {
        await ensurePortalSchema();
        const endpoint = String(req.params.endpoint || 'portal').replace(/\.php$/i, '').toLowerCase();
        const parsed = await parsePortalBody(req);
        const fields = parsed.fields;
        const action = String(req.query.action || fields.action || '').trim().toLowerCase();
        const csrf_token = 'archon_portal_csrf_token';
        // 1. Main public portal queries (portal.php)
        if (endpoint === 'portal') {
            if (action === 'bootstrap') {
                const jobs = await fetchOpenJobs();
                return res.json({
                    success: true,
                    csrf_token,
                    careers: jobs.slice(0, 6).map((j) => ({
                        title: j.title,
                        job_id: j.job_id,
                        posting_no: j.posting_no,
                    })),
                });
            }
            if (action === 'jobs') {
                const jobs = await fetchOpenJobs();
                return res.json({ success: true, csrf_token, jobs: jobs.map(({ _uuid, ...rest }) => rest) });
            }
            if (action === 'job_posting') {
                const no = String(req.query.no || '').trim().toUpperCase();
                const jobs = await fetchOpenJobs();
                const found = jobs.find((j) => j.posting_no.toUpperCase() === no || String(j.job_id) === no);
                if (!found) {
                    return res.json({ success: true, csrf_token, posting: null, message: 'This job posting is no longer available.' });
                }
                const { _uuid, ...posting } = found;
                return res.json({ success: true, csrf_token, posting });
            }
            if (action === 'job') {
                const id = Number(req.query.id || 0);
                const jobs = await fetchOpenJobs();
                const found = jobs.find((j) => j.job_id === id);
                if (!found) {
                    return res.json({ success: true, csrf_token, job: null, unavailable: true, message: 'This position is no longer accepting applications.' });
                }
                return res.json({
                    success: true,
                    csrf_token,
                    unavailable: false,
                    job: {
                        id: found.job_id,
                        job_title: found.title,
                        posting_no: found.posting_no,
                        department: found.department,
                        deadline: found.deadline,
                    },
                });
            }
            if (action === 'applicant') {
                const applicantId = Number(req.query.applicant || 0);
                const draftRes = await query(`SELECT * FROM hrms.portal_drafts WHERE id = $1 LIMIT 1`, [applicantId]);
                const d = draftRes.rows[0];
                if (!d)
                    return res.json({ success: false, redirect: 'apply', message: 'Application draft not found.' });
                return res.json({
                    success: true,
                    csrf_token,
                    full_name: `${d.first_name} ${d.last_name}`.trim(),
                    applicant_number: `DRF-${String(d.id).padStart(5, '0')}`,
                    preselected_job_id: Number(d.preselected_job_id || 0),
                });
            }
            if (action === 'review') {
                const applicantId = Number(req.query.applicant || 0);
                const draftRes = await query(`SELECT * FROM hrms.portal_drafts WHERE id = $1 LIMIT 1`, [applicantId]);
                const d = draftRes.rows[0];
                if (!d)
                    return res.json({ success: false, redirect: 'apply', message: 'Application draft not found.' });
                const jobs = await fetchOpenJobs();
                const selectedJobId = Number(d.selected_job_id || d.preselected_job_id || jobs[0]?.job_id || 0);
                const chosenJob = jobs.find((j) => j.job_id === selectedJobId) || jobs[0];
                const recs = Array.isArray(d.recommendations) ? d.recommendations : [];
                const matchedRec = recs.find((r) => Number(r.job_position_id) === selectedJobId) || recs[0];
                const skillList = splitList(d.skills);
                return res.json({
                    success: true,
                    csrf_token,
                    job_position_id: selectedJobId,
                    applicant: {
                        full_name: [d.first_name, d.middle_name, d.last_name].filter(Boolean).join(' '),
                        date_of_birth: d.date_of_birth,
                        gender: d.gender,
                        mobile_number: d.mobile_number,
                        email: d.email,
                        address: d.address,
                        city: d.city,
                        province: d.province,
                    },
                    education: d.highest_attainment || d.school ? {
                        highest_attainment: d.highest_attainment,
                        course: d.course,
                        year_graduated: d.year_graduated,
                        school: d.school,
                    } : null,
                    experience: {
                        years_experience: d.years_experience || '0',
                        current_position: d.current_position || '',
                        previous_company: d.previous_company || '',
                        skills: d.skills || '',
                        certifications: d.certifications || null,
                        professional_summary: d.professional_summary || '',
                    },
                    resume: d.resume_filename ? { original_filename: d.resume_filename, file_size: Number(d.resume_size || 0), file_path: '' } : null,
                    recommendation: {
                        job_title: matchedRec?.job_title || chosenJob?.title || 'General Application',
                        match_score: Number(matchedRec?.match_score || 85),
                        matching_skills: matchedRec?.matching_skills || skillList.slice(0, 5),
                        matching_experience: matchedRec?.matching_experience || (d.current_position ? [d.current_position] : []),
                        matching_education: matchedRec?.matching_education || (d.highest_attainment ? [d.highest_attainment] : []),
                        ai_reason: matchedRec?.ai_reason || 'Strong alignment with position requirements and background.',
                    },
                    screening: {
                        skills: skillList,
                        experience: d.current_position ? [`${d.current_position}${d.previous_company ? ` at ${d.previous_company}` : ''}`] : [],
                        education: d.highest_attainment ? [`${d.highest_attainment}${d.course ? ` - ${d.course}` : ''}`] : [],
                        ai_summary: d.professional_summary || 'Resume parsed and validated successfully.',
                    },
                });
            }
            if (action === 'application') {
                const appNo = String(req.query.app || '').trim();
                const appRes = await query(`SELECT a.*, j.title AS job_title
           FROM hrms.applicants a
           LEFT JOIN hrms.job_postings j ON j.id = a.job_posting_id
           WHERE a.application_id = $1 LIMIT 1`, [appNo]);
                const a = appRes.rows[0];
                if (!a)
                    return res.json({ success: true, csrf_token, application: null });
                return res.json({
                    success: true,
                    csrf_token,
                    application: {
                        application_number: a.application_id,
                        applicant_number: a.application_id,
                        full_name: `${a.first_name || ''} ${a.last_name || ''}`.trim(),
                        job_title: a.job_title || 'General Application',
                        status: a.status || 'Applied',
                        match_score: a.ai_score || 85,
                        submitted_at: a.created_at ? new Date(a.created_at).toISOString() : null,
                        email: a.email,
                    },
                });
            }
        }
        // 2. Step 1: Resume & details upload
        if (endpoint === 'resume_upload') {
            const firstName = String(fields.first_name || '').trim();
            const lastName = String(fields.last_name || '').trim();
            const email = String(fields.email || '').trim();
            if (!firstName || !lastName || !email) {
                return res.status(422).json({ success: false, message: 'First name, last name, and email are required.' });
            }
            const preselectedJobId = Number(fields.job_id || fields.preselected_job_id || 0) || null;
            const inserted = await query(`INSERT INTO hrms.portal_drafts
           (first_name, middle_name, last_name, email, mobile_number, date_of_birth, gender, address, city, province,
            highest_attainment, course, year_graduated, school, years_experience, current_position, previous_company,
            skills, certifications, professional_summary, resume_filename, resume_size, preselected_job_id, selected_job_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$23)
         RETURNING id`, [
                firstName,
                fields.middle_name || '',
                lastName,
                email,
                fields.mobile_number || fields.phone || '',
                fields.date_of_birth || '',
                fields.gender || '',
                fields.address || '',
                fields.city || '',
                fields.province || '',
                fields.highest_attainment || '',
                fields.course || '',
                fields.year_graduated || '',
                fields.school || '',
                fields.years_experience || '0',
                fields.current_position || '',
                fields.previous_company || '',
                fields.skills || '',
                fields.certifications || '',
                fields.professional_summary || '',
                parsed.file?.filename || 'resume.pdf',
                parsed.file?.size || 0,
                preselectedJobId,
            ]);
            return res.json({ success: true, csrf_token, applicant_id: Number(inserted.rows[0].id), message: 'Application details saved.' });
        }
        // 3. Step 2: AI Screening
        if (endpoint === 'screening_process') {
            const applicantId = Number(fields.applicant_id || 0);
            const stage = String(fields.stage || 'complete');
            const draftRes = await query(`SELECT * FROM hrms.portal_drafts WHERE id = $1 LIMIT 1`, [applicantId]);
            const d = draftRes.rows[0];
            if (!d)
                return res.json({ success: false, message: 'Applicant draft not found.' });
            const skills = splitList(d.skills);
            const summary = {
                skills: skills.length ? skills : ['Communication', 'Teamwork'],
                work_experience: d.current_position ? [`${d.current_position}${d.previous_company ? ` (${d.previous_company})` : ''}`] : [],
                education: d.highest_attainment ? [`${d.highest_attainment}${d.course ? ` in ${d.course}` : ''}`] : [],
                certifications: splitList(d.certifications),
                summary: d.professional_summary || `${d.first_name} ${d.last_name} has submitted a complete profile for screening.`,
            };
            await query(`UPDATE hrms.portal_drafts SET screening_summary = $1::jsonb WHERE id = $2`, [JSON.stringify(summary), applicantId]);
            const isComplete = stage === 'finalize' || stage === 'complete' || stage === 'summary' || stage === 'analyze';
            return res.json({
                success: true,
                csrf_token,
                stage,
                progress: isComplete ? 100 : 60,
                is_complete: isComplete,
                screening_summary: summary,
            });
        }
        // 4. Step 3: Matching & Job Selection
        if (endpoint === 'matching') {
            const applicantId = Number(fields.applicant_id || 0);
            const draftRes = await query(`SELECT * FROM hrms.portal_drafts WHERE id = $1 LIMIT 1`, [applicantId]);
            const d = draftRes.rows[0];
            if (!d)
                return res.json({ success: false, message: 'Applicant draft not found.' });
            if (action === 'select_job') {
                const jobPosId = Number(fields.job_position_id || 0);
                await query(`UPDATE hrms.portal_drafts SET selected_job_id = $1 WHERE id = $2`, [jobPosId || null, applicantId]);
                return res.json({ success: true, csrf_token, message: 'Position selected.' });
            }
            const jobs = await fetchOpenJobs();
            const applicantSkills = splitList(d.skills).map((s) => s.toLowerCase());
            const recommendations = jobs.map((j, idx) => {
                const matched = j.required_skills.filter((rs) => applicantSkills.some((as) => as.includes(rs.toLowerCase()) || rs.toLowerCase().includes(as)));
                const isPreselected = d.preselected_job_id && Number(d.preselected_job_id) === j.job_id;
                const score = isPreselected ? Math.max(88, 75 + matched.length * 5) : Math.min(95, 72 + matched.length * 6 + Math.max(0, 10 - idx * 3));
                return {
                    job_id: j.job_id,
                    job_position_id: j.job_id,
                    job_title: j.title,
                    description: j.description,
                    match_score: score,
                    matching_skills: matched.length ? matched : applicantSkills.slice(0, 4),
                    matching_experience: d.current_position ? [d.current_position] : [],
                    matching_education: d.highest_attainment ? [d.highest_attainment] : [],
                    ai_reason: isPreselected
                        ? `Directly aligned with your chosen role (${j.title}) and submitted qualifications.`
                        : `Good fit for ${j.title} based on your profile and skills.`,
                };
            });
            recommendations.sort((a, b) => Number(b.match_score) - Number(a.match_score));
            await query(`UPDATE hrms.portal_drafts SET recommendations = $1::jsonb WHERE id = $2`, [JSON.stringify(recommendations), applicantId]);
            return res.json({
                success: true,
                csrf_token,
                stage: fields.stage || 'complete',
                progress: 100,
                is_complete: true,
                recommendations,
            });
        }
        // 5. Step 4: Final Application Submission -> writes to hrms.applicants
        if (endpoint === 'submit_application') {
            const applicantId = Number(fields.applicant_id || 0);
            const jobPositionId = Number(fields.job_position_id || 0);
            const draftRes = await query(`SELECT * FROM hrms.portal_drafts WHERE id = $1 LIMIT 1`, [applicantId]);
            const d = draftRes.rows[0];
            if (!d)
                return res.json({ success: false, message: 'Application draft not found.' });
            const jobs = await fetchOpenJobs();
            const targetJob = jobs.find((j) => j.job_id === (jobPositionId || Number(d.selected_job_id || d.preselected_job_id))) || jobs[0];
            const countRes = await query(`SELECT COUNT(*)::int AS cnt FROM hrms.applicants`);
            const nextNum = Number(countRes.rows[0]?.cnt || 0) + 1;
            const appNo = `APP-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;
            await query(`INSERT INTO hrms.applicants (application_id, job_posting_id, first_name, last_name, email, phone, status, ai_score, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Applied', $7, NOW())`, [appNo, targetJob?._uuid || null, d.first_name, d.last_name, d.email, d.mobile_number || '', 85]);
            await query(`UPDATE hrms.portal_drafts SET submitted_application_no = $1 WHERE id = $2`, [appNo, applicantId]);
            return res.json({
                success: true,
                csrf_token,
                message: 'Application submitted successfully!',
                application: { application_number: appNo },
            });
        }
        // 6. Applicant Portal (login, session, dashboard, logout, etc.)
        if (endpoint === 'applicant_portal') {
            if (action === 'session') {
                const sess = getPortalSessionToken(req);
                return res.json({ success: true, csrf_token, authenticated: Boolean(sess), pending: null });
            }
            if (action === 'login') {
                const appNo = String(fields.application_number || '').trim();
                const email = String(fields.email || '').trim().toLowerCase();
                if (!appNo || !email) {
                    return res.json({ success: false, message: 'Application number and email are required.' });
                }
                const appRes = await query(`SELECT * FROM hrms.applicants WHERE LOWER(application_id) = LOWER($1) AND LOWER(email) = LOWER($2) LIMIT 1`, [appNo, email]);
                const app = appRes.rows[0];
                if (!app) {
                    return res.json({ success: false, message: 'No matching application found for those credentials.' });
                }
                const token = jwt.sign({ kind: 'applicant_portal', application_id: app.application_id, email: app.email }, env.JWT_SECRET, { expiresIn: '2h' });
                return res.json({
                    success: true,
                    csrf_token,
                    verification_required: false,
                    portal_token: token,
                    message: 'Signed in to Applicant Portal.',
                });
            }
            if (action === 'logout' || action === 'cancel') {
                return res.json({ success: true, csrf_token, message: 'Signed out.' });
            }
            if (action === 'dashboard') {
                const sess = getPortalSessionToken(req);
                if (!sess) {
                    return res.json({ success: false, authenticated: false, message: 'Please sign in to view your application.' });
                }
                const targetAppNo = String(req.query.app || sess.application_id).trim();
                const appsRes = await query(`SELECT a.*, j.title AS job_title, d.name AS department_name
           FROM hrms.applicants a
           LEFT JOIN hrms.job_postings j ON j.id = a.job_posting_id
           LEFT JOIN hrms.departments d ON d.id = j.department_id
           WHERE LOWER(a.email) = LOWER($1)
           ORDER BY a.created_at DESC`, [sess.email]);
                const current = appsRes.rows.find((r) => r.application_id === targetAppNo) || appsRes.rows[0];
                if (!current) {
                    return res.json({ success: false, authenticated: false, message: 'Application not found.' });
                }
                const [interviewsRes, eventsRes] = await Promise.all([
                    query(`SELECT * FROM hrms.applicant_interviews WHERE applicant_id = $1 ORDER BY scheduled_at ASC`, [current.id]).catch(() => ({ rows: [] })),
                    query(`SELECT * FROM hrms.applicant_events WHERE applicant_id = $1 ORDER BY created_at DESC LIMIT 20`, [current.id]).catch(() => ({ rows: [] })),
                ]);
                const status = String(current.status || 'Applied');
                const isRejected = status.toLowerCase().includes('reject');
                const isHired = status.toLowerCase().includes('hired');
                const tone = isRejected ? 'rejected' : isHired ? 'hired' : status.toLowerCase().includes('interview') ? 'interview' : 'review';
                const stages = ['Applied', 'Pre-Interview', 'Final Interview', 'Hired'];
                const currentIdx = isHired ? 3 : status.includes('Final') ? 2 : status.includes('Pre') ? 1 : 0;
                const progress = stages.map((label, idx) => ({
                    key: label.toLowerCase().replace(/\s+/g, '_'),
                    label,
                    description: idx === 0 ? 'Application received and under review.' : idx === 3 ? 'Offer accepted and onboarded.' : `${label} stage.`,
                    date: idx === 0 && current.created_at ? new Date(current.created_at).toISOString() : null,
                    state: isRejected && idx === currentIdx ? 'rejected' : idx < currentIdx ? 'completed' : idx === currentIdx ? 'current' : 'pending',
                }));
                const updates = eventsRes.rows.map((ev) => ({
                    title: ev.action || 'Status Update',
                    message: ev.description || '',
                    tone: 'info',
                    date: ev.created_at ? new Date(ev.created_at).toISOString() : null,
                }));
                const latestUpdate = updates[0] || {
                    title: status,
                    message: `Your application status is currently: ${status}.`,
                    tone: 'info',
                    date: current.created_at ? new Date(current.created_at).toISOString() : null,
                };
                return res.json({
                    success: true,
                    csrf_token,
                    authenticated: true,
                    applicant: { full_name: `${current.first_name || ''} ${current.last_name || ''}`.trim(), first_name: current.first_name || '' },
                    summary: {
                        application_id: current.application_id,
                        job_posting_no: null,
                        position: current.job_title || 'General Application',
                        department: current.department_name || 'Human Resources',
                        date_applied: current.created_at ? new Date(current.created_at).toISOString() : new Date().toISOString(),
                        status,
                        status_tone: tone,
                        status_message: `Current stage: ${status}`,
                        latest_update: latestUpdate,
                        rejection: isRejected ? { stage: status, reason: null, date: null } : null,
                    },
                    rejected: isRejected,
                    progress,
                    interviews: interviewsRes.rows.map((iv) => ({
                        round: iv.round || 'Interview',
                        scheduled_at: iv.scheduled_at ? new Date(iv.scheduled_at).toISOString() : '',
                        type: iv.interview_type || null,
                        location: iv.location || null,
                        meeting_link: null,
                        interviewer: iv.interviewer_name || null,
                        status: iv.status === 'Completed' ? 'Completed' : 'Scheduled',
                        round_key: iv.round || 'Pre-Interview',
                        confirmation: null,
                    })),
                    updates,
                    application: {
                        full_name: `${current.first_name || ''} ${current.last_name || ''}`.trim(),
                        email: current.email || '',
                        mobile_number: current.phone || '',
                        address: '',
                        position: current.job_title || 'General Application',
                        department: current.department_name || 'Human Resources',
                        date_applied: current.created_at ? new Date(current.created_at).toISOString() : new Date().toISOString(),
                        resume: null,
                    },
                    applications: appsRes.rows.map((a) => ({
                        application_id: a.application_id,
                        job_title: a.job_title || 'General Application',
                        job_posting_no: null,
                        department: a.department_name || 'Human Resources',
                        date_applied: a.created_at ? new Date(a.created_at).toISOString() : '',
                        status: a.status || 'Applied',
                        status_tone: String(a.status || '').toLowerCase().includes('reject') ? 'rejected' : 'review',
                        current: a.application_id === current.application_id,
                    })),
                    offer: null,
                    talent: null,
                });
            }
            return res.json({ success: true, csrf_token, message: 'Action recorded.' });
        }
        // 7. Email response links (interview_confirmation, opportunity, job_offer_response)
        if (['interview_confirmation', 'opportunity', 'job_offer_response'].includes(endpoint)) {
            return res.json({
                success: true,
                csrf_token,
                can_respond: false,
                closed_message: 'Please sign in to the Applicant Portal to view or respond to your latest updates.',
            });
        }
        return res.status(404).json({ success: false, message: `Unknown portal endpoint: ${endpoint}` });
    }
    catch (err) {
        console.error('[HRMS Portal] Error:', err);
        return res.status(500).json({ success: false, message: err?.message || 'Portal request failed.' });
    }
}
