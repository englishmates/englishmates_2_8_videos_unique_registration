import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/lms-api.js';

export default withLambda(legacyHandler.handler);
