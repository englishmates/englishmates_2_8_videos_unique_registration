import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/calling-token.js';

export default withLambda(legacyHandler.handler);
