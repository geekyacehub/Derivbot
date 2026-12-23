'use strict';
// The PostgreSQL-backed suites skip themselves when no dedicated test database is
// configured, so they can run in an ordinary checkout. That makes a green run
// meaningless in CI if the database variable is ever missing or misnamed: twenty
// suites would print "skipped" and the job would still pass. CI's ledger job sets
// POSTGRES_TESTS_REQUIRED=1, and this gate then fails the run instead.
function skipWithoutDatabase(env,label,variable){
  if(typeof label!=='string'||!label||typeof variable!=='string'||!/^[A-Z][A-Z0-9_]*$/.test(variable))throw Error('Invalid database gate arguments');
  const configured=!!env&&typeof env[variable]==='string'&&env[variable].length>0;
  if(configured)return false;
  if(env&&env.POSTGRES_TESTS_REQUIRED==='1'){
    console.error(`${label} requires ${variable}, which is not set (POSTGRES_TESTS_REQUIRED=1).`);
    process.exitCode=1;
    return true;
  }
  console.log(`${label} skipped: no dedicated test database configured`);
  return true;
}
module.exports={skipWithoutDatabase};
