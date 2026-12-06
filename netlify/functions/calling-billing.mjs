import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/calling-billing.js';

export default withLambda(legacyHandler.handler);
