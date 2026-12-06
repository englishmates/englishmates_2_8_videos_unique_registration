import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/tutor-dashboard.js';

export default withLambda(legacyHandler.handler);
