import type {Account,Env} from '../../types';import type {PostgresDatabase} from './database';import {workflowRead} from '../../services/workflow';
export const readWorkflow=(db:PostgresDatabase,a:Account,e:Env,cursor='',target='')=>workflowRead(db,a,e,cursor,target);
