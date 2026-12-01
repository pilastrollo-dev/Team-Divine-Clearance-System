// Offices whose staff belong to ONE college. Their approvals/payments are only visible to staff of the student's college.
//  DEAN = Concerned Dean, SC = Department Student Council (each department has its own council), DEPT = Department Head (monitors escalations).
const COLLEGE_OFFICES = ['DEAN', 'DEPT', 'SC'];
const COLLEGE_SIGNERS = ['DEAN', 'SC'];   // approvals routed by the student's college

module.exports = { COLLEGE_OFFICES, COLLEGE_SIGNERS };
