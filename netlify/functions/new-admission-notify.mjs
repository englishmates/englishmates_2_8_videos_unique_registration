import { withLambda } from '@netlify/aws-lambda-compat';
import 'firebase-admin';
import legacyHandler from '../lambda-handlers/new-admission-notify.js';

export default withLambda(legacyHandler.handler);
