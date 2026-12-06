import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/google-oauth.js';

export default withLambda(legacyHandler.handler);
