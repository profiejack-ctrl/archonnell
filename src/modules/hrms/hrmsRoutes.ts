import { Router } from 'express';
import * as hrmsController from './hrmsController.js';
import { handleBridgeAction } from './hrmsBridgeController.js';
import { downloadDocument201 } from './hrmsEssController.js';
import { handlePortalRequest } from './hrmsPortalController.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';

const router = Router();

// --- Universal Frontend Bridge (Handles all legacy action requests cleanly) ---
router.all('/bridge', handleBridgeAction);

// --- Public Career Portal, Job Postings & Applicant Portal (public.html) ---
router.all('/portal/:endpoint', handlePortalRequest);

// --- 201 Document Download/Preview ---
router.get('/documents/:id', downloadDocument201);

// --- Public Endpoints (Career portal & applicants) ---
router.get('/jobs', hrmsController.getJobs);
router.post('/applicants', hrmsController.applyJob);

// --- Authenticated Endpoints ---
router.use(authenticate);

// Department & Position
router.get('/departments', hrmsController.getDepartments);
router.post('/departments', authorize(['superadmin', 'hr_admin']), hrmsController.createDepartment);

router.get('/positions', hrmsController.getPositions);
router.post('/positions', authorize(['superadmin', 'hr_admin']), hrmsController.createPosition);

// Employees
router.get('/employees/next-no', authorize(['superadmin', 'hr_admin']), hrmsController.getNextEmployeeNo);
router.get('/employees', hrmsController.getEmployees);
router.get('/employees/:id', hrmsController.getEmployee);
router.post('/employees', authorize(['superadmin', 'hr_admin']), hrmsController.createEmployee);
router.put('/employees/:id', authorize(['superadmin', 'hr_admin']), hrmsController.updateEmployee);
router.post('/employees/:id/face', authorize(['superadmin', 'hr_admin']), hrmsController.registerEmployeeFace);

// Jobs & Recruitment (Admin)
router.post('/jobs', authorize(['superadmin', 'hr_admin']), hrmsController.createJob);
router.get('/applicants', authorize(['superadmin', 'hr_admin']), hrmsController.getApplicants);
router.patch('/applicants/:id/status', authorize(['superadmin', 'hr_admin']), hrmsController.updateApplicantStage);
router.post('/applicants/:id/hire', authorize(['superadmin', 'hr_admin']), hrmsController.hireApplicant);

// Onboarding
router.get('/onboarding/:employeeId', hrmsController.getOnboarding);
router.patch('/onboarding/:taskId', authorize(['superadmin', 'hr_admin']), hrmsController.toggleOnboarding);

export default router;
