INSERT INTO users (email,password_hash) values ('a@example.test',:'hash'),('b@example.test',:'hash'),('c@example.test',:'hash');
INSERT INTO teams (name) values ('Paper'),('Brook');
INSERT INTO team_members(user_id,team_id,role) VALUES(1,1,'owner'),(2,2,'owner'),(3,1,'member');
INSERT INTO activity_logs(team_id,user_id,action) SELECT 1,1,CASE WHEN n<5 THEN 'UPDATE_ACCOUNT' WHEN n<12 THEN 'UPDATE_PASSWORD' ELSE 'SIGN_IN' END FROM generate_series(1,24) n;
INSERT INTO activity_logs(team_id,user_id,action) VALUES(1,3,'HIDDEN_TEAMMATE'),(2,1,'HIDDEN_OTHER'),(2,2,'B_ONLY');
ALTER DATABASE activity_comparison SET log_statement='all';
