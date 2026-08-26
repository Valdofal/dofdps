#!/usr/bin/env bash
# À coller/exécuter dans AWS CloudShell (console AWS -> icône terminal en haut à droite) :
# déjà authentifié avec ton compte, aucune configuration locale nécessaire.
#
# Crée : une paire de clés SSH, un security group (22/80/443), une instance t3.micro Ubuntu 22.04.
# Ajuste REGION si besoin (eu-west-3 = Paris).

set -euo pipefail

REGION="${REGION:-eu-west-3}"
KEY_NAME="dofdps-key"
SG_NAME="dofdps-sg"
INSTANCE_TYPE="t3.micro"   # éligible free tier ; monte à t3.small si besoin de marge

echo "==> AMI Ubuntu 22.04 LTS (x86_64) la plus récente"
AMI_ID=$(aws ec2 describe-images \
  --owners 099720109477 \
  --filters "Name=name,Values=ubuntu/images/hvm-ssd*/ubuntu-jammy-22.04-amd64-server-*" "Name=state,Values=available" \
  --region "$REGION" \
  --query 'sort_by(Images, &CreationDate)[-1].ImageId' --output text)
echo "AMI: $AMI_ID"

echo "==> Paire de clés SSH"
if ! aws ec2 describe-key-pairs --key-names "$KEY_NAME" --region "$REGION" >/dev/null 2>&1; then
  aws ec2 create-key-pair --key-name "$KEY_NAME" --region "$REGION" \
    --query 'KeyMaterial' --output text > "$KEY_NAME.pem"
  chmod 400 "$KEY_NAME.pem"
  echo "Clé créée : $KEY_NAME.pem — télécharge-la maintenant depuis CloudShell"
  echo "(menu Actions > Download file > chemin: $KEY_NAME.pem), tu en auras besoin pour te connecter en SSH."
else
  echo "Clé $KEY_NAME déjà existante, réutilisée (le fichier .pem n'est récupérable qu'à la création)."
fi

echo "==> Security group (22 SSH / 80 HTTP / 443 HTTPS)"
SG_ID=$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$SG_NAME" \
  --region "$REGION" --query 'SecurityGroups[0].GroupId' --output text 2>/dev/null || true)
if [[ -z "${SG_ID:-}" || "$SG_ID" == "None" ]]; then
  VPC_ID=$(aws ec2 describe-vpcs --filters "Name=isDefault,Values=true" \
    --region "$REGION" --query 'Vpcs[0].VpcId' --output text)
  SG_ID=$(aws ec2 create-security-group --group-name "$SG_NAME" --description "DofDPS API" \
    --vpc-id "$VPC_ID" --region "$REGION" --query 'GroupId' --output text)
  for PORT in 22 80 443; do
    aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port "$PORT" \
      --cidr 0.0.0.0/0 --region "$REGION" >/dev/null
  done
fi
echo "Security group: $SG_ID"

echo "==> Lancement de l'instance ($INSTANCE_TYPE)"
INSTANCE_ID=$(aws ec2 run-instances \
  --image-id "$AMI_ID" \
  --instance-type "$INSTANCE_TYPE" \
  --key-name "$KEY_NAME" \
  --security-group-ids "$SG_ID" \
  --region "$REGION" \
  --tag-specifications 'ResourceType=instance,Tags=[{Key=Name,Value=dofdps-api}]' \
  --query 'Instances[0].InstanceId' --output text)
echo "Instance: $INSTANCE_ID (démarrage...)"

aws ec2 wait instance-running --instance-ids "$INSTANCE_ID" --region "$REGION"
IP=$(aws ec2 describe-instances --instance-ids "$INSTANCE_ID" --region "$REGION" \
  --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)

echo ""
echo "=================================================="
echo "Instance prête. IP publique : $IP"
echo ""
echo "Connexion SSH (depuis CloudShell ou ta machine avec le .pem téléchargé) :"
echo "  ssh -i $KEY_NAME.pem ubuntu@$IP"
echo ""
echo "Puis, une fois connecté, lance server/deploy/setup-ec2.sh (voir DEPLOY.md)."
echo "=================================================="
