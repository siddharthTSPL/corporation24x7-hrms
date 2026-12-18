const { z, PERSONAL_ROLES, nowFrom, repoFrom: leaveRepoFrom } = require("../leave/common");
const { accessFrom } = require("../access");
const { getDefaultRepo } = require("./miscRepo");

const repoFrom = (deps) => (deps && deps.miscRepo) || getDefaultRepo();

module.exports = { z, PERSONAL_ROLES, nowFrom, repoFrom, leaveRepoFrom, accessFrom };
