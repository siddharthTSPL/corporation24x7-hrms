const { z, PERSONAL_ROLES, dateKey, nowFrom, repoFrom: leaveRepoFrom } = require("../leave/common");
const { getDefaultRepo } = require("./attendanceRepo");

const repoFrom = (deps) => (deps && deps.attendanceRepo) || getDefaultRepo();

module.exports = { z, PERSONAL_ROLES, dateKey, nowFrom, repoFrom, leaveRepoFrom };
