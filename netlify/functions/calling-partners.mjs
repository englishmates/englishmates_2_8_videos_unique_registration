import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/calling-partners.js';

export default withLambda(legacyHandler.handler);
